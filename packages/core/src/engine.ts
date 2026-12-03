import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runCheck, tail } from "./check.ts";
import { compileDomain, compileWorktree } from "./compile.ts";
import { loadProject } from "./memory/project.ts";
import type { Notifier } from "./notify/types.ts";
import type { Runners, RunResult } from "./runners/types.ts";
import type { TaskStore } from "./tasks/store.ts";
import type { Status, Task } from "./tasks/types.ts";
import { createWorktree, diffState, TASK_DIR, touchedTestFiles } from "./workspace.ts";

export const PLAN_TEMPLATE =
  "## Goal (1 line)\n## Steps (max 7, one line each)\n## Files I'll touch\n## Risks\n## How we'll check it";

export interface EngineOptions {
  /** How often to look for a stop request while the agent runs. */
  pollMs?: number;
  checkTimeoutMs?: number;
}

export interface PromptInput {
  task: Pick<Task, "goal" | "checkCmd" | "plan">;
  /** Project context, when it could not be written into the worktree as AGENTS.md. */
  context: string | null;
  progress?: string;
  lastCheck?: string;
  planOnly?: boolean;
}

/** Stable parts first (cache-friendly), then the goal, then what changes per iteration. */
export function buildPrompt({ task, context, progress, lastCheck, planOnly }: PromptInput): string {
  const parts: string[] = [];
  if (context) parts.push(`# Project context\n\n${context.trim()}`);
  parts.push(`# Task\n\n${task.goal}`);
  parts.push(
    task.checkCmd
      ? `# Done when\n\n\`${task.checkCmd}\` exits 0. The system runs it after you finish; you cannot change it.`
      : "# Done when\n\nThe goal is met. There is no automatic check, so say exactly what you verified.",
  );
  if (planOnly) {
    parts.push(
      `Do not change any files. Reply with only a plan in exactly this format:\n\n${PLAN_TEMPLATE}`,
    );
    return parts.join("\n\n");
  }
  if (task.plan) parts.push(`# Approved plan\n\n${task.plan.trim()}`);
  parts.push(`# Progress so far\n\n${progress?.trim() || "Nothing yet: this is the first run."}`);
  if (lastCheck) parts.push(`# Last check output (failed)\n\n\`\`\`\n${lastCheck}\n\`\`\``);
  parts.push(
    [
      "# Rules",
      "- Work only in this directory, on the current branch. Never push or merge.",
      "- Do not edit or delete existing tests to make the check pass.",
      `- Before you finish, append a short note to ${TASK_DIR}/progress.md: what you did, what is left, what failed.`,
    ].join("\n"),
  );
  return parts.join("\n\n");
}

function readProgress(dir: string): string {
  try {
    return readFileSync(join(dir, TASK_DIR, "progress.md"), "utf8");
  } catch {
    return "";
  }
}

/**
 * Run one claimed task to a resting state: done, failed, cancelled or awaiting_approval.
 * Never merges; the branch is left for review and the worktree is kept.
 */
export async function runTask(
  store: TaskStore,
  task: Task,
  runners: Runners,
  notify: Notifier,
  opts: EngineOptions = {},
): Promise<Task> {
  const { pollMs = 2000, checkTimeoutMs = 10 * 60_000 } = opts;
  const id = task.id;
  let current = task;
  let worktree: string | null = null;

  const send = async (text: string) => {
    try {
      await notify.send(text);
    } catch (err) {
      store.event(id, "error", `notify failed: ${String(err)}`);
    }
  };
  const setStatus = (status: Status) => {
    if (current.status !== status) current = store.update(id, { status });
  };
  const finish = async (status: Status, detail: string, error: string | null = null) => {
    let message = detail;
    if (worktree && status !== "awaiting_approval") {
      let files = "unknown";
      try {
        files = diffState(worktree).files.join(", ") || "none";
      } catch {}
      message += `\nBranch ${current.branch} (not merged). Changed files: ${files}`;
      store.event(id, "log", message);
    }
    if (error) store.event(id, "error", error);
    current = store.update(id, { status, error });
    await send(`[${id}] ${status}: ${current.title}\n${message}`);
    return current;
  };

  try {
    const project = loadProject(task.domain, task.project);
    compileDomain(task.domain);
    const wt = createWorktree(project.repo, id);
    worktree = wt.dir;
    current = store.update(id, { branch: wt.branch, worktree: wt.dir });
    const { context, mcpConfig } = compileWorktree(task, wt.dir);
    const runner = runners[task.agent];

    const runAgent = async (
      prompt: string,
      readOnly: boolean,
    ): Promise<RunResult & { stopped: boolean }> => {
      const controller = new AbortController();
      const timer = setInterval(() => {
        if (store.get(id)?.stopRequested) controller.abort();
      }, pollMs);
      try {
        const result = await runner.run({
          prompt,
          cwd: wt.dir,
          domain: task.domain,
          mcpConfig,
          readOnly,
          signal: controller.signal,
          onEvent: (type, message) => store.event(id, type, message),
        });
        current = store.update(id, {
          costUsd: current.costUsd + result.costUsd,
          tokensIn: current.tokensIn + result.tokensIn,
          tokensOut: current.tokensOut + result.tokensOut,
        });
        store.event(
          id,
          "cost",
          `$${result.costUsd.toFixed(4)} this run, $${current.costUsd.toFixed(4)} total`,
        );
        return { ...result, stopped: controller.signal.aborted };
      } finally {
        clearInterval(timer);
      }
    };

    if (task.planGate && !task.plan) {
      setStatus("planning");
      const result = await runAgent(buildPrompt({ task, context, planOnly: true }), true);
      if (result.stopped) return await finish("cancelled", "Stopped while planning.");
      if (!result.ok)
        return await finish("failed", "Planning failed.", `plan run failed: ${result.summary}`);
      current = store.update(id, { plan: result.summary });
      return await finish(
        "awaiting_approval",
        `Plan ready. Approve with: aos task approve ${id}\n\n${result.summary}`,
      );
    }

    let lastHash = diffState(wt.dir).hash;
    let unchanged = 0;
    let lastCheck: string | undefined;
    const warned = new Set<string>();

    while (current.iterations < current.maxIterations) {
      current = store.get(id) ?? current;
      if (current.stopRequested) return await finish("cancelled", "Stopped on request.");
      if (current.budgetUsd !== null && current.costUsd >= current.budgetUsd) {
        return await finish(
          "failed",
          "Budget used up.",
          `budget $${current.budgetUsd} exceeded ($${current.costUsd.toFixed(2)})`,
        );
      }
      setStatus("running");
      current = store.update(id, { iterations: current.iterations + 1 });
      store.event(id, "log", `iteration ${current.iterations}/${current.maxIterations}`);

      const prompt = buildPrompt({
        task: current,
        context,
        progress: readProgress(wt.dir),
        lastCheck,
      });
      const result = await runAgent(prompt, false);
      if (result.stopped) return await finish("cancelled", "Stopped on request.");
      if (!result.ok)
        return await finish("failed", "Agent run failed.", `agent failed: ${result.summary}`);

      const touched = touchedTestFiles(wt.dir).filter((f) => !warned.has(f));
      if (touched.length > 0) {
        for (const f of touched) warned.add(f);
        const message = `Existing test files changed or deleted: ${touched.join(", ")}`;
        store.event(id, "warning", message);
        await send(`[${id}] warning: ${message}`);
      }

      if (!current.checkCmd) return await finish("done", result.summary);

      setStatus("checking");
      const check = await runCheck(current.checkCmd, wt.dir, checkTimeoutMs);
      if (check.ok) {
        store.event(id, "check", "passed");
        return await finish("done", result.summary);
      }
      lastCheck = tail(check.output);
      store.event(id, "check", `failed:\n${lastCheck}`);

      const { hash } = diffState(wt.dir);
      unchanged = hash === lastHash ? unchanged + 1 : 0;
      lastHash = hash;
      if (unchanged >= 2) {
        return await finish(
          "failed",
          "No progress.",
          "no progress: nothing changed in 2 consecutive iterations",
        );
      }
    }
    const error =
      current.maxIterations === 1
        ? "check failed"
        : `check still failing after ${current.maxIterations} iterations`;
    return await finish("failed", "Check failed.", error);
  } catch (err) {
    return await finish(
      "failed",
      "Task crashed.",
      err instanceof Error ? err.message : String(err),
    );
  }
}
