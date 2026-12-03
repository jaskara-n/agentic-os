#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { Command, InvalidArgumentError } from "commander";
import { compileDomain } from "../compile.ts";
import { runEvals } from "../evals.ts";
import { addProject, initHome } from "../memory/init.ts";
import { lintMemory } from "../memory/lint.ts";
import { listDomains, loadProject } from "../memory/project.ts";
import { notifierFromEnv } from "../notify/index.ts";
import { startTelegramBot } from "../notify/telegram.ts";
import { aosHome, paths } from "../paths.ts";
import { buildClaudeEnv } from "../runners/claude.ts";
import { buildCodexEnv } from "../runners/codex.ts";
import { defaultRunners } from "../runners/index.ts";
import { TaskStore } from "../tasks/store.ts";
import { AGENTS, type Agent, FINISHED, type Task } from "../tasks/types.ts";
import { startWorker } from "../worker.ts";
import { removeWorktree } from "../workspace.ts";

const program: Command = new Command("aos").description("Personal agentic OS");

function agentArg(value: string): Agent {
  if (!(AGENTS as readonly string[]).includes(value)) {
    throw new InvalidArgumentError(`Must be one of: ${AGENTS.join(", ")}`);
  }
  return value as Agent;
}

function positiveInt(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new InvalidArgumentError("Must be a positive integer");
  return n;
}

function positiveNumber(value: string): number {
  const n = Number(value);
  if (!(n > 0)) throw new InvalidArgumentError("Must be a positive number");
  return n;
}

function withStore<T>(fn: (store: TaskStore) => T): T {
  const store = new TaskStore();
  try {
    return fn(store);
  } finally {
    store.close();
  }
}

function getTask(store: TaskStore, id: string): Task {
  const task = store.get(id);
  if (!task) program.error(`No task ${id}`);
  return task;
}

program
  .command("init")
  .description("Create the memory layout in AOS_HOME (never overwrites)")
  .action(() => {
    initHome();
    console.log(`Initialised ${aosHome()}`);
  });

program
  .command("project")
  .description("Manage projects")
  .command("add <domain> <name> <repoPath>")
  .description("Create a project's memory folder")
  .option("--agent <agent>", "default agent: claude or codex", agentArg)
  .option("--check <cmd>", "default done-check command")
  .action(
    (domain: string, name: string, repoPath: string, opts: { agent?: Agent; check?: string }) => {
      console.log(`Project at ${addProject(domain, name, repoPath, opts)}`);
    },
  );

program
  .command("compile [domain]")
  .description("Write per-domain agent config (all domains by default)")
  .action((domain?: string) => {
    for (const d of domain ? [domain] : listDomains()) {
      compileDomain(d);
      console.log(`Compiled ${d}`);
    }
  });

program
  .command("memory")
  .description("Memory tools")
  .command("lint")
  .description("Check line caps and hidden Unicode")
  .action(() => {
    const issues = lintMemory();
    for (const i of issues) console.log(`${i.path}: ${i.message}`);
    console.log(issues.length ? `${issues.length} issue(s)` : "Memory OK");
    if (issues.length) process.exitCode = 1;
  });

const task = program.command("task").description("Manage tasks");

interface AddOptions {
  agent?: Agent;
  loop?: string | boolean;
  plan?: boolean;
  check?: string;
  budget?: number;
  title?: string;
}

task
  .command("add <target> <goal>")
  .description('Queue a task, e.g. aos task add work/api "fix the login bug"')
  .option("--agent <agent>", "claude or codex (default: the project's)", agentArg)
  .option("--loop [n]", "loop until the check passes, at most n iterations (default 5)")
  .option("--plan", "write a plan and wait for approval first")
  .option("--check <cmd>", "done-check command (default: the project's)")
  .option("--budget <usd>", "stop once cost reaches this", positiveNumber)
  .option("--title <title>", "short title (default: first line of the goal)")
  .action((target: string, goal: string, opts: AddOptions) => {
    const [domain, project, ...rest] = target.split("/");
    if (!domain || !project || rest.length) program.error("Target must be <domain>/<project>");
    const config = loadProject(domain, project);
    const checkCmd = opts.check ?? config.check;
    if (opts.loop && !checkCmd)
      program.error("--loop needs a done-check (--check or the project's check)");
    const created = withStore((store) =>
      store.create({
        title: opts.title ?? (goal.split("\n")[0] ?? goal).slice(0, 80),
        goal,
        domain,
        project,
        agent: opts.agent ?? config.agent,
        mode: opts.loop ? "loop" : "single",
        maxIterations: typeof opts.loop === "string" ? positiveInt(opts.loop) : undefined,
        planGate: opts.plan ?? false,
        checkCmd,
        budgetUsd: opts.budget,
      }),
    );
    console.log(
      `Queued ${created.id} (${created.agent}, ${created.mode}, max ${created.maxIterations})`,
    );
  });

task
  .command("list")
  .description("List tasks, newest first")
  .action(() =>
    withStore((store) => {
      for (const t of store.list()) {
        const where = `${t.domain}/${t.project}`.padEnd(20);
        const cost = `$${t.costUsd.toFixed(2)}`.padStart(7);
        console.log(
          `${t.id}  ${t.status.padEnd(17)} ${where} ${t.agent.padEnd(6)} ${cost}  ${t.title}`,
        );
      }
    }),
  );

task
  .command("show <id>")
  .description("Show a task and its events")
  .action((id: string) =>
    withStore((store) => {
      const t = getTask(store, id);
      const lines = [
        `${t.id} ${t.status}: ${t.title}`,
        `${t.domain}/${t.project} · ${t.agent} · ${t.mode} · ${t.iterations}/${t.maxIterations} iterations`,
        `cost $${t.costUsd.toFixed(4)}${t.budgetUsd ? ` of $${t.budgetUsd}` : ""} · tokens ${t.tokensIn} in / ${t.tokensOut} out`,
        `check: ${t.checkCmd ?? "none"}`,
        t.branch ? `branch: ${t.branch} · worktree: ${t.worktree ?? "removed"}` : "",
        t.error ? `error: ${t.error}` : "",
        `\nGoal:\n${t.goal}`,
        t.plan ? `\nPlan:\n${t.plan}` : "",
        "\nEvents:",
      ];
      console.log(lines.filter(Boolean).join("\n"));
      for (const e of store.events(id))
        console.log(`${e.ts.slice(11, 19)} ${e.type.padEnd(7)} ${e.message}`);
    }),
  );

task
  .command("approve <id>")
  .description("Approve a task's plan and queue it")
  .action((id: string) =>
    withStore((store) => {
      if (getTask(store, id).status !== "awaiting_approval")
        program.error(`${id} is not awaiting approval`);
      console.log(`${id}: ${store.approvePlan(id).status}`);
    }),
  );

task
  .command("stop <id>")
  .description("Stop a task (running tasks stop within a few seconds)")
  .action((id: string) =>
    withStore((store) => {
      getTask(store, id);
      console.log(`${id}: ${store.requestStop(id).status} (stop requested)`);
    }),
  );

task
  .command("clean <id>")
  .description("Remove the task's worktree (the branch is kept)")
  .action((id: string) =>
    withStore((store) => {
      const t = getTask(store, id);
      if (!t.worktree) program.error(`${id} has no worktree`);
      if (!FINISHED.includes(t.status) && t.status !== "awaiting_approval") {
        program.error(`${id} is ${t.status}; stop it first`);
      }
      removeWorktree(loadProject(t.domain, t.project).repo, t.worktree);
      store.update(id, { worktree: null });
      console.log(`Removed ${t.worktree}; branch ${t.branch} kept`);
    }),
  );

program
  .command("worker")
  .description("Run queued tasks")
  .option("-c, --concurrency <n>", "tasks at once", positiveInt, 2)
  .action(async (opts: { concurrency: number }) => {
    const store = new TaskStore();
    await startWorker({
      store,
      runners: defaultRunners,
      notify: notifierFromEnv(),
      concurrency: opts.concurrency,
    });
    store.close();
  });

program
  .command("bot")
  .description("Telegram bot: /list /status /stop /approve")
  .action(async () => {
    await startTelegramBot(new TaskStore());
  });

program
  .command("eval [name]")
  .description("Run evals from AOS_HOME/evals/*.yaml (stop the worker first)")
  .action(async (name?: string) => {
    const store = new TaskStore();
    const reports = await runEvals(store, defaultRunners, notifierFromEnv(), name);
    store.close();
    let cost = 0;
    let seconds = 0;
    for (const r of reports) {
      cost += r.costUsd;
      seconds += r.seconds;
      const verdict = r.passAll ? "PASS" : "FAIL";
      console.log(
        `${verdict} ${r.name}: ${r.passes}/${r.runs} · $${r.costUsd.toFixed(2)} · ${r.seconds}s`,
      );
    }
    const passed = reports.filter((r) => r.passAll).length;
    console.log(`pass^k ${passed}/${reports.length} evals · $${cost.toFixed(2)} · ${seconds}s`);
    if (passed < reports.length) process.exitCode = 1;
  });

program
  .command("login <domain> <agent>")
  .description("Log an agent in for one domain (each domain has its own config dir)")
  .action((domain: string, agentName: string) => {
    const agent = agentArg(agentName);
    const claude = agent === "claude";
    const cmd = claude ? "claude" : "codex";
    const args = claude ? ["auth", "login"] : ["login"];
    const env = claude ? buildClaudeEnv(domain) : buildCodexEnv(domain);
    compileDomain(domain);
    const envName = claude ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME";
    console.log(`${envName}=${paths.agentConfig(domain, agent)} ${cmd} ${args.join(" ")}`);
    process.exitCode = spawnSync(cmd, args, { env, stdio: "inherit" }).status ?? 1;
  });

try {
  await program.parseAsync();
} catch (err) {
  console.error(`aos: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
