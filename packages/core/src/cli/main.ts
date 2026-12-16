#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { Command, InvalidArgumentError } from "commander";
import { ACCOUNT_NAME, DEFAULT_ACCOUNT, saveProvider } from "../accounts.ts";
import { compileAccount } from "../compile.ts";
import { acceptTask } from "../engine.ts";
import { runEvals } from "../evals.ts";
import { addProject, initHome } from "../memory/init.ts";
import { lintMemory } from "../memory/lint.ts";
import { allowSite, loadProject, setMaxAgents } from "../memory/project.ts";
import { notifierFromEnv } from "../notify/index.ts";
import { startTelegramBot } from "../notify/telegram.ts";
import { aosHome, paths } from "../paths.ts";
import { buildClaudeEnv } from "../runners/claude.ts";
import { buildCodexEnv } from "../runners/codex.ts";
import { defaultRunners } from "../runners/index.ts";
import { TaskStore } from "../tasks/store.ts";
import {
  AGENTS,
  type Agent,
  BROWSERS,
  type Browser,
  FINISHED,
  REVIEWS,
  type Task,
  WRAPS,
  type Wrap,
} from "../tasks/types.ts";
import { startWorker } from "../worker.ts";
import { removeWorktree } from "../workspace.ts";

const program: Command = new Command("aos").description("Personal agentic OS");

function browserArg(value: string): Browser {
  if (!(BROWSERS as readonly string[]).includes(value))
    throw new InvalidArgumentError(`Must be one of: ${BROWSERS.join(", ")}`);
  return value as Browser;
}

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

const project = program.command("project").description("Manage projects");

project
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
  account?: string;
  browser?: Browser;
  interview?: boolean;
  design?: boolean;
  chat?: boolean;
  after?: string[];
}

task
  .command("add <target> <goal>")
  .description('Queue a task, e.g. aos task add work/api "fix the login bug"')
  .option("--agent <agent>", "claude or codex (default: the project's)", agentArg)
  .option("--loop [n]", "loop until the check passes, at most n iterations (default 5)")
  .option("--plan", "write a plan and wait for approval first")
  .option("--chat", "talk it through in rounds (changes no code)")
  .option(
    "--interview",
    "question me in rounds, then write the product spec when I ask (changes no code)",
  )
  .option(
    "--design",
    "question me in rounds, then write the system design with diagrams and decisions (changes no code)",
  )
  .option("--after <id...>", "start only once these tasks are accepted (merged)")
  .option("--check <cmd>", "done-check command (default: the project's)")
  .option("--budget <usd>", "stop once cost reaches this", positiveNumber)
  .option("--title <title>", "short title (default: first line of the goal)")
  .option("--account <name>", "login to use (default: the project's, then the area's, then main)")
  .option(
    "--browser <kind>",
    "check in a browser: none, headless or chrome (default: the project's, then the area's, then none)",
    browserArg,
  )
  .action((target: string, goal: string, opts: AddOptions) => {
    const [domain, project, ...rest] = target.split("/");
    if (!domain || !project || rest.length) program.error("Target must be <domain>/<project>");
    const config = loadProject(domain, project);
    const checkCmd = opts.check ?? config.check;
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
        kind: opts.design ? "design" : opts.interview ? "interview" : opts.chat ? "chat" : "build",
        checkCmd,
        budgetUsd: opts.budget,
        account: opts.account,
        browser: opts.browser,
        after: opts.after,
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
      getTask(store, id);
      try {
        console.log(`${id}: ${store.approvePlan(id).status}`);
      } catch (err) {
        program.error(err instanceof Error ? err.message : String(err));
      }
    }),
  );

/** Run a store action on a task, printing its new status or the error. */
function act(id: string, fn: (store: TaskStore) => Task) {
  withStore((store) => {
    getTask(store, id);
    try {
      console.log(`${id}: ${fn(store).status}`);
    } catch (err) {
      program.error(err instanceof Error ? err.message : String(err));
    }
  });
}

task
  .command("say <id> <message>")
  .alias("answer")
  .description("Reply in a conversation (chat, interview, design); the agent answers next")
  .action((id: string, message: string) => act(id, (store) => store.say(id, message)));

task
  .command("write <id> <what> [note]")
  .description(`Ask a conversation to write: ${WRAPS.join(", ")} (memory you approve, or tasks)`)
  .action((id: string, what: string, note?: string) => {
    if (!WRAPS.includes(what as Wrap)) program.error(`what must be one of: ${WRAPS.join(", ")}`);
    act(id, (store) => store.requestWrap(id, what as Wrap, note));
  });

task
  .command("end <id>")
  .description("End a conversation")
  .action((id: string) => act(id, (store) => store.endConversation(id)));

for (const verdict of REVIEWS) {
  task
    .command(`${verdict === "accepted" ? "accept" : "reject"} <id> [note]`)
    .description(
      verdict === "accepted"
        ? "Keep a finished task's work: merges its branch into your code"
        : "Turn down a finished task's work, with an optional reason",
    )
    .action((id: string, note?: string) =>
      withStore((store) => {
        getTask(store, id);
        try {
          const done =
            verdict === "accepted"
              ? acceptTask(store, id, note ?? null)
              : store.review(id, verdict, note ?? null);
          console.log(`${id}: ${done.review}`);
        } catch (err) {
          program.error(err instanceof Error ? err.message : String(err));
        }
      }),
    );
}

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
  .command("go <id>")
  .description("Start a queued task without waiting for the tasks it was ordered after")
  .action((id: string) => act(id, (store) => store.stopWaiting(id)));

project
  .command("allow <target> <sites...>")
  .description(
    "Let a project's agents reach these websites (e.g. registry.npmjs.org, *.solana.com)",
  )
  .action((target: string, sites: string[]) => {
    const [domain, name] = target.split("/");
    if (!domain || !name) program.error("Target must be <domain>/<project>");
    for (const site of sites) allowSite(domain, name, site);
    console.log(`${target} may reach: ${loadProject(domain, name).network.join(", ")}`);
  });

project
  .command("agents <target> <n>")
  .description("How many build tasks may run at once in a project (1 = one after another)")
  .action((target: string, n: string) => {
    const [domain, name] = target.split("/");
    if (!domain || !name) program.error("Target must be <domain>/<project>");
    setMaxAgents(domain, name, positiveInt(n));
    console.log(`${target}: ${positiveInt(n)} at once`);
  });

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
  .description("Telegram bot: /new /list /status /stop /approve")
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
  .command("login <agent> [account]")
  .description(
    'Log an agent into a named account (default "main"). Pick it per area (area.yaml), project (project.yaml) or task',
  )
  .action((agentName: string, account: string = DEFAULT_ACCOUNT) => {
    const agent = agentArg(agentName);
    if (!ACCOUNT_NAME.test(account))
      program.error("Account names: letters, digits, '.', '_' or '-'");
    const claude = agent === "claude";
    const cmd = claude ? "claude" : "codex";
    const args = claude ? ["auth", "login"] : ["login"];
    const env = claude ? buildClaudeEnv(account) : buildCodexEnv(account);
    compileAccount(agent, account);
    const envName = claude ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME";
    console.log(`${envName}=${paths.account(agent, account)} ${cmd} ${args.join(" ")}`);
    process.exitCode = spawnSync(cmd, args, { env, stdio: "inherit" }).status ?? 1;
  });

const account = program.command("account").description("Accounts that use another model server");

account
  .command("add <agent> <name>")
  .description(
    "Add an account that runs the agent on another model server, e.g. GLM: aos account add claude glm --base-url https://api.z.ai/api/anthropic --model glm-4.6. The key comes from AOS_PROVIDER_KEY or a prompt",
  )
  .requiredOption("--base-url <url>", "the server's URL")
  .requiredOption("--model <model>", "model name on that server")
  .option("--price <in,out>", "USD per million input,output tokens, for the usage estimate")
  .option("--wire-api <api>", "Codex only: chat or responses")
  .action(
    async (
      agentName: string,
      name: string,
      opts: { baseUrl: string; model: string; price?: string; wireApi?: "chat" | "responses" },
    ) => {
      const agent = agentArg(agentName);
      const [input, output] = (opts.price ?? "").split(",").map(Number);
      const price =
        opts.price && Number.isFinite(input) && Number.isFinite(output)
          ? { input: input as number, output: output as number }
          : undefined;
      if (opts.price && !price) program.error("--price must be two numbers: in,out");
      let key = process.env.AOS_PROVIDER_KEY ?? "";
      if (!key) {
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        key = await rl.question("API key (empty for a local server without one): ");
        rl.close();
      }
      saveProvider(
        agent,
        name,
        { baseUrl: opts.baseUrl, model: opts.model, wireApi: opts.wireApi, price },
        key || "none",
      );
      compileAccount(agent, name);
      console.log(
        `Saved ${agent} account "${name}" (${opts.model}). Use it with --account ${name}, or accounts: { ${agent}: ${name} } in area.yaml or project.yaml.`,
      );
    },
  );

try {
  await program.parseAsync();
} catch (err) {
  console.error(`aos: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
