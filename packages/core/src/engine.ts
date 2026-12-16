import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { alwaysChecks, resolveAccount } from "./accounts.ts";
import { runCheck, tail } from "./check.ts";
import { compileAccount, compileWorktree } from "./compile.ts";
import {
  type ConversationInput,
  DESIGN_FILE,
  isConversation,
  parseTasks,
  SPEC_FILE,
  turnPrompt,
  wrapFile,
  writeDrafts,
  writePrompt,
} from "./conversation.ts";
import { git } from "./git.ts";
import { lastSession, liveUsage } from "./live.ts";
import { loadPolicy } from "./memory/policy.ts";
import { loadProject, SITE } from "./memory/project.ts";
import type { ProposalDraft } from "./memory/proposals.ts";
import {
  applyProposal,
  GUIDE_FILE,
  memoryGuide,
  PROPOSALS_FILE,
  readProposals,
  reviewReasons,
} from "./memory/proposals.ts";
import type { Notifier } from "./notify/types.ts";
import { paths } from "./paths.ts";
import { checklist } from "./plan.ts";
import { type Runners, type RunResult, short } from "./runners/types.ts";
import type { TaskStore } from "./tasks/store.ts";
import type { Browser, Status, Task } from "./tasks/types.ts";
import {
  BROWSER_SERVER,
  browserServer,
  freePort,
  keepScreenshots,
  PROOF_FILE,
  readProof,
  resolveBrowser,
  SHOTS_DIR,
} from "./verify.ts";
import {
  archiveWorktree,
  createWorktree,
  deletions,
  deletionWarning,
  diffState,
  mergeTaskBranch,
  TASK_DIR,
  touchedTestFiles,
} from "./workspace.ts";

export const PLAN_TEMPLATE =
  "## Goal (1 line)\n## Steps (max 7, one line each)\n## Files I'll touch\n## Risks\n## Done when\n- (2 to 5 checkable things you will show, one per line)";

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
  /** How the agent can check its work in a browser, and the port its app must use. */
  browser?: { kind: Browser; port: number };
  /** Checks every task in this project must prove (area.yaml / project.yaml "always"). */
  always?: string[];
  /** The project has a system design (wiki/architecture.md) to keep true. */
  design?: boolean;
  /** Websites the agent's commands can reach; null = it runs offline. */
  sites?: string[] | null;
}

/** "Needs sites: a.com, b.com" in an agent's reply: websites it was blocked from. */
export function neededSites(reply: string): string[] {
  const line = /^\W*needs sites:\s*(.+)$/im.exec(reply)?.[1] ?? "";
  return [
    ...new Set(
      line
        .split(/[,\s]+/)
        .map((s) =>
          s
            .toLowerCase()
            .replace(/^[`'"]+/, "")
            .replace(/^https?:\/\//, "")
            .replace(/[/:`'"].*$/, ""),
        )
        .filter((s) => SITE.test(s)),
    ),
  ].slice(0, 10);
}

function browserHelp({ kind, port }: { kind: Browser; port: number }): string | null {
  if (kind === "none") return null;
  const start = `Start the app on port ${port} (PORT is set; the project's boot.md says how to start it) and open http://localhost:${port}.`;
  return kind === "headless"
    ? `# Check it in a browser\n\n${start} Use the browser tools to check each item and take a screenshot of each, saved as ${TASK_DIR}/${SHOTS_DIR}/<short-name>.png. Stop the app before you finish.`
    : `# Check it in a browser\n\n${start} Use Claude in Chrome. It is your user's own browser, signed in to their accounts: open only http://localhost:${port}, and change nothing outside it. Describe what you saw. Stop the app before you finish.`;
}

/** Stable parts first (cache-friendly), then the goal, then what changes per iteration. */
export function buildPrompt({
  task,
  context,
  progress,
  lastCheck,
  planOnly,
  browser,
  always = [],
  design = false,
  sites,
}: PromptInput): string {
  const parts: string[] = [];
  if (context) parts.push(`# Project context\n\n${context.trim()}`);
  parts.push(`# Task\n\n${task.goal}`);
  const items = checklist(task.plan, always);
  const done = [
    "# Done when",
    items.length > 0 ? items.map((i) => `- ${i}`).join("\n") : "The goal is met.",
  ];
  if (task.checkCmd) {
    done.push(
      `Also, \`${task.checkCmd}\` must exit 0. The system runs it after you finish; you cannot change it.`,
    );
  }
  if (planOnly) {
    parts.push(done.join("\n\n"));
    parts.push(
      `Do not change any files. Reply with only a plan in exactly this format:\n\n${PLAN_TEMPLATE}\n\nEach "Done when" line must be something you can show: a command and its output, a page in the browser, a file's content.${always.length > 0 ? " Include every line listed under Done when above, word for word." : ""}`,
    );
    return parts.join("\n\n");
  }
  done.push(
    `Prove it: before you finish, write ${TASK_DIR}/${PROOF_FILE} with one line per item: \`- [x] <item>: how you checked it and what you saw\` (the command and its output, or the page and what it showed). Use \`- [ ]\` for anything you could not check, and say why. Never claim a check you did not run.`,
  );
  parts.push(done.join("\n\n"));
  const help = browser && browserHelp(browser);
  if (help) parts.push(help);
  if (task.plan) parts.push(`# Approved plan\n\n${task.plan.trim()}`);
  parts.push(`# Progress so far\n\n${progress?.trim() || "Nothing yet: this is the first run."}`);
  if (lastCheck) parts.push(`# Last check output (failed)\n\n\`\`\`\n${lastCheck}\n\`\`\``);
  parts.push(
    [
      "# Rules",
      "- Work only in this directory, on the current branch. Never push or merge.",
      "- Do not edit or delete existing tests to make the check pass.",
      "- Stop any server or background process you started before you finish.",
      ...(sites === undefined
        ? []
        : [
            sites && sites.length > 0
              ? `- Your commands can reach only these websites: ${sites.join(", ")}. If you need another one, do what you can without it and end your reply with a line \`Needs sites: <host>, <host>\` so your user can allow them.`
              : "- Your commands have no internet. If you need a website, do what you can without it and end your reply with a line `Needs sites: <host>, <host>` so your user can allow them.",
          ]),
      `- Before you finish, append a short note to ${TASK_DIR}/progress.md: what you did, what is left, what failed.`,
      `- If you learned something future tasks should know, suggest it for memory: read ${TASK_DIR}/${GUIDE_FILE} and follow it. Never edit memory files yourself.`,
      ...(design
        ? [
            `- If you changed how the parts connect (a new service, module, API, data store or data flow), suggest the whole updated project/${DESIGN_FILE} with \`Replace: yes\`, diagrams fixed to match.`,
          ]
        : []),
    ].join("\n"),
  );
  return parts.join("\n\n");
}

function readOptional(file: string): string | null {
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

function readProgress(dir: string): string {
  try {
    return readFileSync(join(dir, TASK_DIR, "progress.md"), "utf8");
  } catch {
    return "";
  }
}

/**
 * Store a task's memory suggestions. Ones the policy allows are saved (and committed) right away;
 * the rest wait for you with the reasons why. Returns a line for the task log, or "".
 */
export function saveSuggestions(
  store: TaskStore,
  task: Pick<Task, "id" | "domain" | "project">,
  drafts: ProposalDraft[],
  externalInput = false,
): string {
  if (drafts.length === 0) return "";
  const policy = loadPolicy(task.domain, task.project);
  // The agent's "Source:" tag is its own claim. If it read the web or outside tools in this
  // task, nothing it suggests is trusted enough to save without you.
  let saved = 0;
  for (const draft of drafts) {
    const reasons = reviewReasons(draft, policy, task.domain, task.project);
    if (externalInput) reasons.push("The agent read web pages or outside tools in this task");
    if (reasons.length === 0) {
      const commit = applyProposal({ ...draft, ...task, taskId: task.id }, draft.content);
      store.addProposal(task, draft, { status: "auto", commit });
      saved++;
    } else store.addProposal(task, draft, { status: "pending", reviewReasons: reasons });
  }
  const waiting = drafts.length - saved;
  return `\nMemory: ${saved} saved automatically, ${waiting} waiting for you.`;
}

type RunAgent = (prompt: string, readOnly: boolean) => Promise<RunResult & { stopped: boolean }>;
type Finish = (status: Status, detail: string, error?: string | null) => Promise<Task>;

/**
 * One round of a conversation: the agent's reply, or what you asked it to write. Either way it
 * ends on your turn. A stopped or failed round ends only that round, never the conversation.
 */
async function converse(
  store: TaskStore,
  task: Task,
  context: string | null,
  runAgent: RunAgent,
  finish: Finish,
  setStatus: (status: Status) => void,
): Promise<Task> {
  if (!isConversation(task.kind)) throw new Error(`${task.id} is not a conversation`);
  const id = task.id;
  const dir = paths.project(task.domain, task.project);
  const input: ConversationInput = {
    kind: task.kind,
    goal: task.goal,
    messages: store.messages(id),
    context,
    spec: readOptional(join(dir, SPEC_FILE)),
    design: readOptional(join(dir, DESIGN_FILE)),
  };
  const wrap = task.wrap;
  setStatus("planning");
  const result = await runAgent(wrap ? writePrompt(input, wrap) : turnPrompt(input), true);
  store.update(id, { wrap: null, stopRequested: false });
  if (result.stopped) {
    store.addMessage(id, "agent", "_Stopped. Send a message to carry on._");
    return finish("awaiting_approval", "Stopped this round.");
  }
  if (!result.ok) {
    return finish(
      "awaiting_approval",
      "This round failed. Send your message again.",
      `round failed: ${short(result.summary)}`,
    );
  }

  if (!wrap) {
    store.addMessage(id, "agent", result.summary.trim());
    return finish("awaiting_approval", `Your turn:\n\n${short(result.summary, 500)}`);
  }

  if (wrap === "tasks") {
    const tasks = parseTasks(result.summary);
    if (tasks.length === 0) {
      return finish(
        "awaiting_approval",
        "No task list came back. Press Plan tasks again.",
        "the agent's reply had no task list in it",
      );
    }
    store.addMessage(
      id,
      "agent",
      `Here ${tasks.length === 1 ? "is 1 task" : `are ${tasks.length} tasks`}, in order. Tick the ones to queue.`,
      tasks,
    );
    return finish("awaiting_approval", `Task list ready: ${tasks.length} tasks to pick from.`);
  }

  const today = new Date().toISOString().slice(0, 10);
  const file = wrapFile(wrap, result.summary, today);
  const drafts = writeDrafts(wrap, result.summary, existsSync(join(dir, file)), today);
  for (const draft of drafts) {
    const where = draft.target.replace(/^project\//, "");
    store.addProposal(task, draft, {
      status: "pending",
      reviewReasons: [
        draft.replace
          ? `Rewrites ${where}: read it before you save`
          : `New: ${where}. Read it before you save`,
      ],
    });
  }
  const list = drafts.map((d) => `\`${d.target.replace(/^project\//, "")}\``).join(", ");
  store.addMessage(
    id,
    "agent",
    `Wrote ${list}. It waits for you on the Memory page: edit or save it there.\n\n---\n\n${result.summary.trim()}`,
  );
  return finish("awaiting_approval", `Written: ${list}. Save it on the Memory page.`);
}

/**
 * Run one claimed task to a resting state: done, failed, cancelled or awaiting_approval.
 * Never merges; the branch is left for review and the worktree is kept.
 */
export const RESUMED = "Worker stopped mid-task: picked up again where it left off";

/** What you told a running agent, as the next turn of its session. */
export function nudgePrompt(note: string): string {
  return [
    "Message from the person who gave you this task, sent while you worked:",
    note,
    "Take it into account and carry on with the task. Helpers you had running were stopped: check what they finished and start them again if you still need them.",
  ].join("\n\n");
}

const CARRY_ON =
  "The worker restarted and cut you off. Carry on with the task from where you stopped. Helpers you had running were stopped: check what they finished and start them again if you still need them.";

const FOLLOW_UP =
  "You finished this task earlier and the person reviewing it sent the message below. If it's a question, answer it plainly without changing any files. If it asks for a change, make it, run the checks, commit, and update .task/verify.md.";

const FOLLOW_UP_MERGED =
  "You finished this task earlier; it was accepted and merged. The person sent the message below: answer it from what you did and what's in the code. Don't change anything: suggest a new task for changes.";

function withNudge(prompt: string, note: string | null): string {
  return note ? `${prompt}\n\n# Message from the person who gave you this task\n\n${note}` : prompt;
}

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
  let repo: string | null = null;
  let externalInput = false;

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
    // Runs cut short (paused for your message, stopped) never report their cost: Claude's logs do.
    const live = current.agent === "claude" ? liveUsage(current) : null;
    if (live) {
      current = store.update(id, {
        costUsd: live.costUsd,
        tokensIn: live.tokensIn,
        tokensOut: live.tokensOut,
      });
    }
    if (worktree && status !== "awaiting_approval") {
      let files = "unknown";
      try {
        files = diffState(worktree).files.join(", ") || "none";
      } catch {}
      message += `\nBranch ${current.branch} (not merged). Changed files: ${files}`;
      store.event(id, "log", message);
      message += saveSuggestions(store, current, readProposals(worktree, TASK_DIR), externalInput);
      const shots = keepScreenshots(worktree, id);
      if (shots > 0)
        store.event(id, "log", `Kept ${shots} screenshot${shots === 1 ? "" : "s"} as proof.`);
      // Done or stopped: free the space now (the branch keeps the work). Failed: keep for a look.
      if (repo && (status === "done" || status === "cancelled")) {
        if (archiveWorktree(repo, worktree, `${current.title}\n\nTask ${id}`)) {
          current = store.update(id, { worktree: null });
        } else store.event(id, "warning", `Could not clean up ${worktree}; left in place.`);
      }
    }
    if (error) store.event(id, "error", error);
    current = store.update(id, { status, error });
    await send(`[${id}] ${status}: ${current.title}\n${message}`);
    return current;
  };

  try {
    const project = loadProject(task.domain, task.project);
    const account = resolveAccount(task);
    compileAccount(task.agent, account.name);
    current = store.update(id, { account: account.name });
    store.event(
      id,
      "log",
      `${task.agent === "claude" ? "Claude" : "Codex"} account: ${account.name} (from the ${account.from} setting)`,
    );
    const interview = isConversation(task.kind);
    const browser = interview ? { browser: "none" as const, from: "task" } : resolveBrowser(task);
    const always = interview ? [] : alwaysChecks(task.domain, task.project);
    const port = await freePort();
    current = store.update(id, { browser: browser.browser });
    if (browser.browser !== "none") {
      store.event(
        id,
        "log",
        `Browser check: ${browser.browser === "chrome" ? "your Chrome" : "headless browser"} (from the ${browser.from} setting), app port ${port}`,
      );
    }
    repo = project.repo;
    const wt = createWorktree(project.repo, id);
    worktree = wt.dir;
    current = store.update(id, { branch: wt.branch, worktree: wt.dir });
    const { context, mcpConfig } = compileWorktree(
      task,
      wt.dir,
      browser.browser === "headless" ? { [BROWSER_SERVER]: browserServer(wt.dir, port) } : {},
    );
    writeFileSync(join(wt.dir, TASK_DIR, GUIDE_FILE), memoryGuide(task.domain, task.project));
    // Only suggestions the agent writes in this run count: never a file planted in the repo.
    rmSync(join(wt.dir, TASK_DIR, PROPOSALS_FILE), { force: true });
    rmSync(join(wt.dir, TASK_DIR, PROOF_FILE), { force: true });
    rmSync(join(wt.dir, TASK_DIR, SHOTS_DIR), { recursive: true, force: true });
    const runner = runners[task.agent];

    // The last thing that happened was a restart: its session is still there to continue.
    const history = store.events(id);
    const restart = history.findLastIndex((e) => e.message === RESUMED);
    let carryPrompt = CARRY_ON;
    let carryOn =
      task.agent === "claude" &&
      restart >= 0 &&
      !history.slice(restart).some((e) => e.type === "agent")
        ? lastSession({ ...current, worktree: wt.dir })
        : null;

    /** Your waiting message, taken so it's passed on once. */
    const takeNudge = (): string | null => {
      const note = store.get(id)?.nudge ?? null;
      if (note) store.update(id, { nudge: null });
      return note;
    };

    const runAgent = async (
      firstPrompt: string,
      readOnly: boolean,
    ): Promise<RunResult & { stopped: boolean }> => {
      const controller = new AbortController();
      let wanted = false;
      const timer = setInterval(() => {
        const now = store.get(id);
        if (now?.stopRequested) controller.abort();
        wanted = Boolean(now?.nudge);
      }, pollMs);
      // A message sent before the run starts goes in with the task.
      let prompt = withNudge(firstPrompt, takeNudge());
      let resume: string | undefined;
      // Cut off by a worker restart: carry on in the same session, with everything it knew.
      if (carryOn) {
        resume = carryOn;
        carryOn = null;
        prompt = withNudge(carryPrompt, takeNudge());
        if (carryPrompt === CARRY_ON) {
          store.event(id, "log", "Continuing the agent's session from before the restart.");
        }
      }
      try {
        for (;;) {
          const model = store.get(id)?.model ?? project.model;
          const result = await runner.run({
            prompt,
            ...(resume ? { resume } : {}),
            pauseWanted: () => wanted,
            cwd: wt.dir,
            ...(existsSync(paths.uploads(id)) ? { dirs: [paths.uploads(id)] } : {}),
            account: account.name,
            mcpConfig,
            readOnly,
            env: { PORT: String(port) },
            chrome: browser.browser === "chrome" && !readOnly,
            allowedSites: task.agent === "claude" ? project.network : [],
            ...(task.agent === "claude" ? { model, helperModel: project.helperModel } : {}),
            signal: controller.signal,
            onEvent: (type, message) => store.event(id, type, message),
          });
          if (result.externalInput) externalInput = true;
          const needs = neededSites(result.summary);
          if (needs.length > 0) store.event(id, "warning", `Needs sites: ${needs.join(", ")}`);
          // Claude's own logs count every session once, including runs that were cut short; a
          // continued session reports a running total, so adding reports would count it twice.
          const live = task.agent === "claude" ? liveUsage(store.get(id) ?? current) : null;
          current = store.update(
            id,
            live
              ? { costUsd: live.costUsd, tokensIn: live.tokensIn, tokensOut: live.tokensOut }
              : {
                  costUsd: current.costUsd + result.costUsd,
                  tokensIn: current.tokensIn + result.tokensIn,
                  tokensOut: current.tokensOut + result.tokensOut,
                },
          );
          store.event(
            id,
            "cost",
            `$${result.costUsd.toFixed(4)} this run, $${current.costUsd.toFixed(4)} total`,
          );
          // Paused for your message: the same session carries on with it, on the model now set.
          const note = result.paused && !controller.signal.aborted ? takeNudge() : null;
          if (note && result.sessionId) {
            store.event(id, "log", "Passed your message to the agent.");
            wanted = false;
            resume = result.sessionId;
            prompt = nudgePrompt(note);
            continue;
          }
          if (note) {
            // No session to continue: start over with the task and your message.
            wanted = false;
            resume = undefined;
            prompt = withNudge(firstPrompt, note);
            continue;
          }
          return { ...result, stopped: controller.signal.aborted };
        }
      } finally {
        clearInterval(timer);
      }
    };

    if (current.followUp) {
      // Your message about finished work: one more turn of its session. Once merged, it only answers.
      const merged = current.review === "accepted";
      current = store.update(id, { followUp: false });
      setStatus("running");
      const before = git(wt.dir, ["rev-parse", "HEAD"]);
      carryOn = task.agent === "claude" ? lastSession({ ...current, worktree: wt.dir }) : null;
      carryPrompt = merged ? FOLLOW_UP_MERGED : FOLLOW_UP;
      const first = `${buildPrompt({ task: current, context, always })}\n\n${carryPrompt}`;
      const result = await runAgent(first, merged);
      if (!result.ok && !result.stopped)
        store.event(id, "error", `agent failed: ${result.summary}`);
      const changed =
        git(wt.dir, ["rev-parse", "HEAD"]) !== before || diffState(wt.dir).files.length > 0;
      if (changed) {
        const proof = readProof(wt.dir);
        // New work on the branch: it needs your review again.
        current = store.update(id, { review: null, reviewNote: null, ...(proof ? { proof } : {}) });
        store.event(id, "log", "The agent changed the work: review it again.");
      }
      return await finish("done", result.summary || "Answered.");
    }

    if (isConversation(task.kind)) {
      return await converse(store, current, context, runAgent, finish, setStatus);
    }

    if (task.planGate && !task.plan) {
      setStatus("planning");
      const result = await runAgent(buildPrompt({ task, context, planOnly: true, always }), true);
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
        browser: { kind: browser.browser, port },
        always,
        design: existsSync(join(paths.project(task.domain, task.project), DESIGN_FILE)),
        sites: task.agent === "claude" ? project.network : null,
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

      const deleted = deletionWarning(deletions(wt.dir));
      if (deleted && !warned.has(deleted)) {
        warned.add(deleted);
        store.event(id, "warning", deleted);
        await send(`[${id}] warning: ${deleted}`);
      }

      const proof = readProof(wt.dir);
      if (proof) current = store.update(id, { proof });
      else
        store.event(
          id,
          "warning",
          `No proof yet: the agent didn't write ${TASK_DIR}/${PROOF_FILE}.`,
        );

      if (!current.checkCmd) {
        if (proof) return await finish("done", result.summary);
        if (current.iterations >= current.maxIterations) {
          return await finish(
            "done",
            `${result.summary}\n\nNo proof was written: check the work yourself.`,
          );
        }
        lastCheck = `You didn't write ${TASK_DIR}/${PROOF_FILE}. Check each "Done when" item and write it.`;
        continue;
      }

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

/**
 * Free disk space: delete working copies of finished tasks (failed ones after `keepFailedDays`).
 * Leftover changes are committed to the task branch first, so nothing is lost.
 */
export function cleanupWorktrees(store: TaskStore, keepFailedDays = 7): number {
  const cutoff = Date.now() - keepFailedDays * 86_400_000;
  let removed = 0;
  for (const t of store.list()) {
    if (!t.worktree || !["done", "cancelled", "failed"].includes(t.status)) continue;
    if (t.status === "failed" && Date.parse(t.updatedAt) > cutoff) continue;
    try {
      const { repo } = loadProject(t.domain, t.project);
      if (archiveWorktree(repo, t.worktree, `${t.title}\n\nTask ${t.id}`)) {
        store.update(t.id, { worktree: null });
        removed++;
      }
    } catch {
      // Project removed or repo gone: leave it for `aos task clean`.
    }
  }
  return removed;
}

/**
 * Accept a finished task: merge its branch into the project's code (build tasks), then record
 * your verdict. Tasks ordered after it can start once this succeeds.
 */
export function acceptTask(store: TaskStore, id: string, note: string | null = null): Task {
  const task = store.get(id);
  if (!task) throw new Error(`Task ${id} not found`);
  if (task.status !== "done")
    throw new Error(`${id} is ${task.status}; only finished work can be accepted`);
  if (task.kind === "build" && task.branch) {
    const { repo } = loadProject(task.domain, task.project);
    const sha = mergeTaskBranch(repo, task.branch, `${task.title}\n\nTask ${task.id}`);
    store.event(
      id,
      "log",
      sha
        ? `Merged ${task.branch} into your code (${sha}).`
        : `${task.branch} had nothing to merge.`,
    );
  }
  return store.review(id, "accepted", note);
}
