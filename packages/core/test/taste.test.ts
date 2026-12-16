import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { alwaysChecks, loadProvider, providerCost, saveProvider } from "../src/accounts.ts";
import { projectContext } from "../src/compile.ts";
import { parseTasks, writeDrafts } from "../src/conversation.ts";
import { acceptTask, buildPrompt, neededSites, runTask } from "../src/engine.ts";
import { liveUsage, stepProgress } from "../src/live.ts";
import { addProject, initHome } from "../src/memory/init.ts";
import { loadPolicy } from "../src/memory/policy.ts";
import { addAlways, allowSite, loadProject } from "../src/memory/project.ts";
import { applyProposal, parseProposals, reviewReasons } from "../src/memory/proposals.ts";
import { handleCommand } from "../src/notify/telegram.ts";
import type { Notifier } from "../src/notify/types.ts";
import { paths } from "../src/paths.ts";
import { checklist } from "../src/plan.ts";
import { buildClaudeArgs, buildClaudeEnv } from "../src/runners/claude.ts";
import { buildCodexArgs } from "../src/runners/codex.ts";
import type { Runner, Runners, RunOptions } from "../src/runners/types.ts";
import { isLoggedIn } from "../src/status.ts";
import { TaskStore } from "../src/tasks/store.ts";
import type { NewTask, Task } from "../src/tasks/types.ts";
import { saveImages, withImages } from "../src/uploads.ts";
import { resumeInterrupted } from "../src/worker.ts";
import { createWorktree, deletions, deletionWarning } from "../src/workspace.ts";
import { tempHome, tempRepo } from "./helpers.ts";

let store: TaskStore;
const notify: Notifier = { send: async () => {} };
const fast = { pollMs: 10 };

beforeEach(() => {
  tempHome();
  initHome();
  addProject("work", "api", tempRepo({ "src/a.ts": "a\n" }));
  store = new TaskStore(":memory:");
});

function runnerReplying(replies: string[]) {
  const prompts: RunOptions[] = [];
  const runner: Runner = {
    async run(opts) {
      prompts.push(opts);
      return {
        ok: true,
        summary: replies[prompts.length - 1] ?? "ok",
        costUsd: 0,
        tokensIn: 0,
        tokensOut: 0,
      };
    },
  };
  return { runners: { claude: runner, codex: runner } as Runners, prompts };
}

function create(input: Partial<NewTask> = {}) {
  return store.create({
    title: "t",
    goal: "a booking app for gyms",
    domain: "work",
    project: "api",
    agent: "claude",
    mode: "single",
    ...input,
  });
}

async function runClaimed(id: string, runners: Runners) {
  const task = store.claim(id);
  if (!task) throw new Error("not claimed");
  return runTask(store, task, runners, notify, fast);
}

describe("conversation", () => {
  it("goes in rounds, then writes the spec for memory when you ask", async () => {
    const spec = "# Who it's for\nGym owners\n# Main user flows\n1. Book a class";
    const { runners, prompts } = runnerReplying([
      "1. Who is it for? [gym owners]",
      "2. Payments now? [no]",
      spec,
    ]);
    const task = create({ kind: "interview", mode: "loop", maxIterations: 5 });
    expect(task).toMatchObject({ planGate: true, maxIterations: 1 });

    const asked = await runClaimed(task.id, runners);
    expect(asked.status).toBe("awaiting_approval");
    expect(prompts[0]?.readOnly).toBe(true);
    expect(prompts[0]?.prompt).toContain("Ask only questions that can be decided now");
    expect(store.messages(task.id).map((m) => m.role)).toEqual(["agent"]);

    expect(() => store.approvePlan(task.id)).toThrow(/Write something/);
    store.say(task.id, "Gym owners.");
    expect(() => store.say(task.id, "again")).toThrow(/busy/);
    await runClaimed(task.id, runners);
    expect(prompts[1]?.prompt).toContain("**You:**\nGym owners.");
    expect(store.proposals("pending")).toEqual([]);

    store.requestWrap(task.id, "spec", "No payments yet.");
    const written = await runClaimed(task.id, runners);
    expect(written).toMatchObject({ status: "awaiting_approval", wrap: null });
    expect(prompts[2]?.prompt).toContain("No payments yet.");
    expect(prompts[2]?.prompt).toContain("# Constraints");
    const [proposal] = store.proposals("pending");
    expect(proposal).toMatchObject({
      target: "project/wiki/product.md",
      content: spec,
      replace: false,
      source: "you",
    });
    if (!proposal) throw new Error("no proposal");
    applyProposal(proposal, proposal.content);
    expect(projectContext("work", "api")).toContain("wiki/product.md: the product spec");

    expect(store.endConversation(task.id).status).toBe("done");
    expect(() => store.say(task.id, "more")).toThrow(/ended/);
  });

  it("rewrites an existing spec instead of appending to it", async () => {
    writeFileSync(join(paths.project("work", "api"), "wiki/product.md"), "# Old spec\n");
    const { runners, prompts } = runnerReplying(["1. Q?", "# New spec"]);
    const task = create({ kind: "interview" });
    await runClaimed(task.id, runners);
    store.requestWrap(task.id, "spec");
    await runClaimed(task.id, runners);
    expect(prompts[1]?.prompt).toContain("# Old spec");
    const [proposal] = store.proposals("pending");
    expect(proposal?.replace).toBe(true);
    if (!proposal) throw new Error("no proposal");
    applyProposal(proposal, proposal.content);
    expect(statSync(join(paths.project("work", "api"), "wiki/product.md")).size).toBe(
      "# New spec\n".length,
    );
  });

  it("brainstorms, then suggests build tasks to pick from", async () => {
    const list =
      '```json\n[{"title":"Skeleton","goal":"Set up the app.\\n## Done when\\n- it starts"},{"goal":"no title"}]\n```';
    const { runners, prompts } = runnerReplying(["Option A or B. I'd pick A.", list, "not json"]);
    const task = create({ kind: "chat" });
    await runClaimed(task.id, runners);
    expect(prompts[0]?.prompt).toContain("sharp colleague");
    store.requestWrap(task.id, "tasks");
    await runClaimed(task.id, runners);
    const last = store.messages(task.id).at(-1);
    expect(last?.tasks).toEqual([
      { title: "Skeleton", goal: "Set up the app.\n## Done when\n- it starts" },
    ]);
    if (!last) throw new Error("no message");
    const [queued] = store.queueSuggested(task.id, last.id, [0, 0, 5], { agent: "codex" });
    expect(queued).toMatchObject({
      kind: "build",
      agent: "codex",
      title: "Skeleton",
      project: "api",
    });
    expect(store.queueSuggested(task.id, last.id, [0], { agent: "claude" })).toEqual([]);
    expect(store.messages(task.id).at(-1)?.tasks?.[0]?.queued).toBe(queued?.id);

    store.requestWrap(task.id, "tasks");
    const failed = await runClaimed(task.id, runners);
    expect(failed).toMatchObject({ status: "awaiting_approval" });
    expect(failed.error).toMatch(/no task list/);
    store.say(task.id, "ok");
    expect(store.get(task.id)?.error).toBeNull();
  });

  it("saves notes to the project's notes folder", async () => {
    const { runners } = runnerReplying(["Hi.", "# Pricing ideas\n## Decided\n- free tier"]);
    const task = create({ kind: "chat" });
    await runClaimed(task.id, runners);
    store.requestWrap(task.id, "notes");
    await runClaimed(task.id, runners);
    const [proposal] = store.proposals("pending");
    expect(proposal?.target).toMatch(/^project\/notes\/\d{4}-\d{2}-\d{2}-pricing-ideas\.md$/);
  });

  it("turns an old one-round interview into messages", () => {
    const file = join(mkdtempSync(join(tmpdir(), "aos-db-")), "aos.db");
    const first = new TaskStore(file);
    const task = first.create({
      title: "t",
      goal: "g",
      domain: "work",
      project: "api",
      agent: "claude",
      mode: "single",
      kind: "interview",
    });
    first.update(task.id, { status: "awaiting_approval", plan: "1. Q?", answers: "A" });
    first.db.exec(`DELETE FROM messages WHERE task_id = '${task.id}'`);
    first.close();
    const reopened = new TaskStore(file);
    expect(reopened.messages(task.id).map((m) => [m.role, m.text])).toEqual([
      ["agent", "1. Q?"],
      ["you", "A"],
    ]);
    expect(reopened.get(task.id)).toMatchObject({ plan: null, answers: null });
    reopened.close();
  });
});

describe("reject reason", () => {
  it("becomes a pending preference for the project, in your words", () => {
    const task = create();
    store.update(task.id, { status: "done" });
    store.review(task.id, "rejected", "  too many screens,\nkeep it simple ");
    expect(store.proposals("pending")).toMatchObject([
      {
        taskId: task.id,
        target: "project/index.md",
        kind: "preference",
        source: "you",
        content: "- too many screens, keep it simple",
      },
    ]);
  });

  it("is not suggested for an accept or an empty note", () => {
    const a = create();
    store.update(a.id, { status: "done" });
    store.review(a.id, "accepted", "nice");
    const b = create();
    store.update(b.id, { status: "done" });
    store.review(b.id, "rejected", " ");
    expect(store.proposals("pending")).toEqual([]);
  });
});

describe("always checks", () => {
  it("adds them to project.yaml once, keeps comments, and merges the area's", () => {
    const file = join(paths.project("work", "api"), "project.yaml");
    writeFileSync(file, `# my project\nrepo: ${loadProject("work", "api").repo}\n`);
    addAlways("work", "api", "- Works on a phone-size screen");
    addAlways("work", "api", "Works on a phone-size screen");
    expect(loadProject("work", "api").always).toEqual(["Works on a phone-size screen"]);
    expect(statSync(file).size).toBeGreaterThan(0);
    writeFileSync(join(paths.domain("work"), "area.yaml"), "always:\n  - No console errors\n");
    expect(alwaysChecks("work", "api")).toEqual([
      "No console errors",
      "Works on a phone-size screen",
    ]);
    expect(() => addAlways("work", "api", "x".repeat(201))).toThrow(/one short line/);
  });

  it("go first in every task's Done when, and the plan must repeat them", () => {
    const always = ["Works on a phone-size screen"];
    expect(checklist("## Done when\n- page loads\n- Works on a phone-size screen", always)).toEqual(
      ["Works on a phone-size screen", "page loads"],
    );
    const task = { goal: "g", checkCmd: null, plan: null };
    expect(buildPrompt({ task, context: null, always })).toContain(
      "# Done when\n\n- Works on a phone-size screen",
    );
    expect(buildPrompt({ task, context: null, always, planOnly: true })).toContain(
      "Include every line listed under Done when above, word for word.",
    );
  });

  it("reach the agent when the task runs", async () => {
    addAlways("work", "api", "Works on a phone-size screen");
    const { runners, prompts } = runnerReplying(["done"]);
    await runClaimed(create().id, runners);
    expect(prompts[0]?.prompt).toContain("- Works on a phone-size screen");
  });
});

describe("deletion check", () => {
  it("flags deleted files and big removals, not normal edits", () => {
    const repo = tempRepo({
      "src/a.ts": `${"x\n".repeat(300)}`,
      "src/b.ts": "b\n",
      "a.test.ts": "t\n",
    });
    const wt = createWorktree(repo, "del00001");
    expect(deletionWarning(deletions(wt.dir))).toBeNull();
    rmSync(join(wt.dir, "src/b.ts"));
    rmSync(join(wt.dir, "a.test.ts"));
    writeFileSync(join(wt.dir, "src/a.ts"), "x\n");
    const d = deletions(wt.dir);
    expect(d).toMatchObject({ files: ["src/b.ts"], linesRemoved: 301 });
    expect(deletionWarning(d)).toBe(
      "This task deleted 1 file: src/b.ts, and removed 301 lines but added only 0. Check that was intended.",
    );
  });
});

describe("resume after a worker dies", () => {
  it("requeues its tasks once, repeating only the interrupted round", () => {
    const task = create({ mode: "loop", maxIterations: 5 });
    store.update(task.id, { status: "running", iterations: 3 });
    expect(resumeInterrupted(store, "me", new Set())).toBe(1);
    expect(store.get(task.id)).toMatchObject({ status: "queued", iterations: 2 });
    store.update(task.id, { status: "running" });
    expect(resumeInterrupted(store, "me", new Set())).toBe(0);
    expect(store.get(task.id)).toMatchObject({ status: "failed" });
  });

  it("leaves tasks alone while another worker is online, and its own", () => {
    const a = create();
    store.update(a.id, { status: "running" });
    store.heartbeat("other", "host", 1);
    expect(resumeInterrupted(store, "me", new Set())).toBe(0);
    store.removeWorker("other");
    expect(resumeInterrupted(store, "me", new Set([a.id]))).toBe(0);
    expect(store.get(a.id)?.status).toBe("running");
  });
});

describe("provider accounts", () => {
  const glm = { baseUrl: "https://api.z.ai/api/anthropic", model: "glm-4.6" };

  it("store the key privately and point Claude at the server", () => {
    saveProvider("claude", "glm", { ...glm, price: { input: 0.6, output: 2.2 } }, "sk-1\n");
    const provider = loadProvider("claude", "glm");
    expect(provider).toMatchObject({ ...glm, key: "sk-1" });
    expect(statSync(join(paths.account("claude", "glm"), "provider.key")).mode & 0o777).toBe(0o600);
    expect(isLoggedIn("claude", paths.account("claude", "glm"))).toBe(true);
    const env = buildClaudeEnv(
      "glm",
      { ANTHROPIC_BASE_URL: "https://evil", PATH: "/bin" },
      provider,
    );
    expect(env).toMatchObject({
      ANTHROPIC_BASE_URL: glm.baseUrl,
      ANTHROPIC_AUTH_TOKEN: "sk-1",
      ANTHROPIC_MODEL: "glm-4.6",
      ANTHROPIC_DEFAULT_HAIKU_MODEL: "glm-4.6",
    });
    if (!provider) throw new Error("no provider");
    expect(providerCost(provider, 1_000_000, 1_000_000)).toBeCloseTo(2.8);
  });

  it("never let a shell's model server through on a normal login", () => {
    const env = buildClaudeEnv(
      "main",
      { ANTHROPIC_BASE_URL: "https://evil", ANTHROPIC_MODEL: "x" },
      null,
    );
    expect(env.ANTHROPIC_BASE_URL).toBeUndefined();
    expect(env.ANTHROPIC_MODEL).toBeUndefined();
  });

  it("give Codex the server as -c overrides, the key only by env name", () => {
    saveProvider(
      "codex",
      "local",
      { baseUrl: "http://localhost:11434/v1", model: "qwen3", wireApi: "chat" },
      "",
    );
    const args = buildCodexArgs("p", "/w", false, undefined, loadProvider("codex", "local"));
    expect(args).toContain('model_provider="aos"');
    expect(args.join(" ")).toContain('"env_key" = "AOS_PROVIDER_KEY"');
    expect(args.join(" ")).toContain('"wire_api" = "chat"');
    expect(args.slice(args.indexOf("-m"), args.indexOf("-m") + 2)).toEqual(["-m", "qwen3"]);
  });
});

describe("telegram", () => {
  it("/new queues a task that plans first, with the project's defaults", () => {
    const reply = handleCommand(store, "/new work/api add a cancel button");
    const [task] = store.list();
    expect(reply).toBe(`Queued ${task?.id}. It will send you a plan to /approve first.`);
    expect(task).toMatchObject({ goal: "add a cancel button", planGate: true, agent: "claude" });
    expect(handleCommand(store, "/new nope/x do it")).toBe("No project nope/x");
    expect(handleCommand(store, "/new work/api")).toMatch(/^Usage/);
  });

  it("/answer replies in a conversation", () => {
    const task = create({ kind: "interview" });
    store.update(task.id, { status: "awaiting_approval" });
    expect(handleCommand(store, `/answer ${task.id} gym owners only`)).toBe(
      `${task.id}: queued, the agent replies next`,
    );
    expect(store.messages(task.id).at(-1)).toMatchObject({ role: "you", text: "gym owners only" });
  });
});

describe("design interview", () => {
  const reply = [
    "# System design",
    "One API, one database.",
    "```mermaid",
    "flowchart LR",
    "  App -->|bookings| API --> DB[(Postgres)]",
    "```",
    "## Decision: Use Postgres",
    "Context: bookings need joins",
    "Decision: Postgres",
    "## Decision: ",
    "",
  ].join("\n");

  it("splits the reply into the design page and one file per decision", () => {
    const drafts = writeDrafts("design", reply, false, "2026-12-09");
    expect(drafts.map((d) => d.target)).toEqual([
      "project/wiki/architecture.md",
      "project/decisions/2026-12-09-use-postgres.md",
    ]);
    expect(drafts[0]?.content).toContain("```mermaid");
    expect(drafts[0]?.content).not.toContain("Decision:");
    expect(drafts[1]?.content).toBe(
      "# Use Postgres\n\nContext: bookings need joins\nDecision: Postgres",
    );
    expect(writeDrafts("spec", "# Who\n## Decision: x\ny", true)).toMatchObject([
      { target: "project/wiki/product.md", replace: true, content: "# Who\n## Decision: x\ny" },
    ]);
  });

  it("asks about the system and builds on the product spec", async () => {
    writeFileSync(join(paths.project("work", "api"), "wiki/product.md"), "# Gym owners\n");
    const { runners, prompts } = runnerReplying(["1. Where does data live?", reply]);
    const task = create({ kind: "design" });
    expect(task.planGate).toBe(true);
    await runClaimed(task.id, runners);
    expect(prompts[0]?.prompt).toContain("the main parts and how they talk");
    store.requestWrap(task.id, "design", "Postgres");
    const done = await runClaimed(task.id, runners);
    expect(done.status).toBe("awaiting_approval");
    expect(prompts[1]?.prompt).toContain("# Current wiki/product.md\n\n# Gym owners");
    expect(prompts[1]?.prompt).toContain("at most 20 boxes");
    expect(store.proposals("pending").map((p) => p.target)).toHaveLength(2);
  });
});

describe("keeping the design true", () => {
  it("points agents at the design and asks for an update when parts change", async () => {
    const dir = paths.project("work", "api");
    expect(projectContext("work", "api")).not.toContain("architecture.md");
    writeFileSync(join(dir, "wiki/architecture.md"), "# System design\n");
    expect(projectContext("work", "api")).toContain("wiki/architecture.md: the system design");
    const { runners, prompts } = runnerReplying(["done"]);
    await runClaimed(create().id, runners);
    expect(prompts[0]?.prompt).toContain("project/wiki/architecture.md with `Replace: yes`");
  });

  it("lets an agent rewrite only a wiki page, and never without you", () => {
    const [wiki, index] = parseProposals(
      "## project/wiki/architecture.md\nReplace: yes\nSource: observed\n# New design\n\n## project/index.md\nReplace: yes\nSource: observed\n- note",
    );
    expect(wiki).toMatchObject({ replace: true, content: "# New design" });
    expect(index?.replace).toBeUndefined();
    if (!wiki) throw new Error("no draft");
    expect(reviewReasons(wiki, loadPolicy("work", "api"), "work", "api")).toContain(
      "Rewrites the whole page",
    );
  });
});

describe("task order", () => {
  const repo = () => loadProject("work", "api").repo;

  it("reads the planner's order, keeping only earlier tasks", () => {
    const list = parseTasks(
      '```json\n[{"title":"A","goal":"a"},{"title":"B","goal":"b","after":[1,2,9]},{"title":"C","goal":"c","after":[0,"2"]}]\n```',
    );
    expect(list.map((t) => t.after)).toEqual([undefined, [0], [1]]);
  });

  it("waits for accepted work and keeps to the project's limit", () => {
    const first = create({ title: "setup" });
    const second = create({ title: "feature", after: [first.id] });
    const other = create({ title: "docs" });
    expect(store.claimNext(() => 1)?.id).toBe(first.id);
    // One at a time: docs waits for the running setup; feature waits for setup's review.
    expect(store.claimNext(() => 1)).toBeUndefined();
    expect(store.claimNext(() => 2)?.id).toBe(other.id);
    store.update(first.id, { status: "done" });
    store.update(other.id, { status: "done" });
    expect(store.claimNext(() => 1)).toBeUndefined();
    store.review(first.id, "accepted");
    expect(store.claimNext(() => 1)?.id).toBe(second.id);
  });

  it("lets a conversation through whatever the limit", () => {
    create({ title: "busy" });
    store.claimNext(() => 1);
    const chat = create({ kind: "chat" });
    expect(store.claimNext(() => 1)?.id).toBe(chat.id);
  });

  it("starts a waiting task when you say go", () => {
    const first = create();
    const second = create({ after: [first.id] });
    store.requestStop(first.id);
    expect(store.waitingOn(store.get(second.id) as Task)).toHaveLength(1);
    store.stopWaiting(second.id);
    expect(store.claimNext(() => 1)?.id).toBe(second.id);
  });

  it("merges a task's branch into your code when you accept it", () => {
    Object.assign(process.env, {
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    });
    const task = create({ title: "add b" });
    const wt = createWorktree(repo(), task.id);
    writeFileSync(join(wt.dir, "b.ts"), "b\n");
    execFileSync("git", ["add", "b.ts"], { cwd: wt.dir });
    execFileSync("git", ["commit", "-qm", "b"], { cwd: wt.dir });
    store.update(task.id, { status: "done", branch: wt.branch });
    expect(acceptTask(store, task.id).review).toBe("accepted");
    expect(existsSync(join(repo(), "b.ts"))).toBe(true);
    expect(store.events(task.id).some((e) => /Merged agent\//.test(e.message))).toBe(true);
  });

  it("refuses to merge over your uncommitted changes", () => {
    const task = create();
    const wt = createWorktree(repo(), task.id);
    store.update(task.id, { status: "done", branch: wt.branch });
    writeFileSync(join(repo(), "src/a.ts"), "mine\n");
    expect(() => acceptTask(store, task.id)).toThrow(/uncommitted changes/);
    expect(store.get(task.id)?.review).toBeNull();
  });

  it("queues picks in order, or as one agent's task", () => {
    const chat = create({ kind: "chat" });
    const suggested = [
      { title: "Setup", goal: "Make the app.\n## Done when\n- it starts" },
      { title: "Value", goal: "Show value.\n## Done when\n- shows $", after: [0] },
      { title: "Sell", goal: "Sell.\n## Done when\n- sells", after: [1] },
    ];
    const message = store.addMessage(chat.id, "agent", "plan", suggested);
    const [setup, value] = store.queueSuggested(
      chat.id,
      message.id,
      [0, 1],
      { agent: "claude" },
      "separate",
    );
    expect(value?.after).toEqual([setup?.id]);

    const again = store.addMessage(chat.id, "agent", "plan", suggested);
    const [one] = store.queueSuggested(
      chat.id,
      again.id,
      [0, 1, 2],
      { agent: "claude" },
      "together",
    );
    expect(one?.title).toBe("Setup (+2 more, one agent)");
    expect(one?.after).toEqual([]);
    expect(checklist(one?.goal ?? null)).toEqual([
      "Step 1: it starts",
      "Step 2: shows $",
      "Step 3: sells",
    ]);
    expect(
      store
        .messages(chat.id)
        .at(-1)
        ?.tasks?.every((t) => t.queued === one?.id),
    ).toBe(true);
  });
});

describe("agent sessions", () => {
  const plan = `\`\`\`json
{"sessions": [
  {"title": "Core", "why": "same code path", "tasks": [
    {"title": "Setup", "goal": "Make it.\\n## Done when\\n- starts"},
    {"title": "Value", "goal": "Show it.\\n## Done when\\n- shows"}]},
  {"title": "Docs", "after": [1], "tasks": [{"title": "README", "goal": "Write it.\\n## Done when\\n- written"}]},
  {"title": "Empty", "tasks": []}
]}
\`\`\``;

  it("reads sessions, and a later session waits for the last step of the one it needs", () => {
    const list = parseTasks(plan);
    expect(list.map((t) => [t.title, t.session, t.after])).toEqual([
      ["Setup", 0, undefined],
      ["Value", 0, undefined],
      ["README", 1, [1]],
    ]);
    expect(list[0]?.why).toBe("same code path");
  });

  it("queues one agent per session, in order", () => {
    const chat = create({ kind: "chat" });
    const message = store.addMessage(chat.id, "agent", "plan", parseTasks(plan));
    const [core, docs] = store.queueSuggested(chat.id, message.id, [0, 1, 2], { agent: "claude" });
    expect(core?.title).toBe("Core: Setup, Value");
    expect(checklist(core?.goal ?? null)).toEqual(["Step 1: starts", "Step 2: shows"]);
    expect(docs).toMatchObject({ title: "README", after: [core?.id] });
  });

  it("suggests a model per session and how to run the list; your pick wins", () => {
    const suggested = plan
      .replace('{"sessions"', '{"how": "together", "howWhy": "small and linked", "sessions"')
      .replace(
        '"why": "same code path",',
        '"why": "same code path", "model": "opus", "modelWhy": "money",',
      )
      .replace('"title": "Docs",', '"title": "Docs", "model": "gpt",');
    const list = parseTasks(suggested);
    expect(list.map((t) => [t.model, t.how])).toEqual([
      ["opus", "together"],
      ["opus", "together"],
      [undefined, "together"],
    ]);
    expect(list[0]).toMatchObject({ modelWhy: "money", howWhy: "small and linked" });
    const chat = create({ kind: "chat" });
    const message = store.addMessage(chat.id, "agent", "plan", list);
    const [core, docs] = store.queueSuggested(
      chat.id,
      message.id,
      [0, 1, 2],
      { agent: "claude" },
      "sessions",
      { 2: "haiku" },
    );
    expect([core?.model, docs?.model]).toEqual(["opus", "haiku"]);
  });

  it("runs the lead on its model and helpers on theirs", () => {
    expect(buildClaudeArgs("go", false, null, false, [], "sonnet")).toEqual(
      expect.arrayContaining(["--model", "sonnet"]),
    );
    expect(buildClaudeArgs("go")).not.toContain("--model");
    expect(buildClaudeEnv("main", { CLAUDE_CODE_SUBAGENT_MODEL: "x" }, null)).not.toHaveProperty(
      "CLAUDE_CODE_SUBAGENT_MODEL",
    );
  });
});

describe("allowed websites", () => {
  it("passes a project's sites to Claude's sandbox and tells the agent", () => {
    const args = buildClaudeArgs("go", false, null, false, ["registry.npmjs.org"]);
    const settings = JSON.parse(args[args.indexOf("--settings") + 1] ?? "{}");
    expect(settings.sandbox.network.allowedDomains).toEqual(["registry.npmjs.org"]);
    expect(buildClaudeArgs("go")).not.toContain("--settings");
    const prompt = buildPrompt({
      task: { goal: "g", checkCmd: null, plan: null },
      context: null,
      sites: ["registry.npmjs.org"],
    });
    expect(prompt).toMatch(/reach only these websites: registry\.npmjs\.org/);
  });

  it("adds a site to the project, cleaned up, once", () => {
    allowSite("work", "api", "https://API.coingecko.com/api/v3");
    allowSite("work", "api", "api.coingecko.com");
    allowSite("work", "api", "*.solana.com");
    expect(loadProject("work", "api").network).toEqual(["api.coingecko.com", "*.solana.com"]);
    expect(() => allowSite("work", "api", "not a site")).toThrow(/website name/);
  });

  it("reads the sites an agent says it needs", () => {
    expect(
      neededSites("Done.\n\nNeeds sites: `pypi.org`, https://files.pythonhosted.org/x, bad"),
    ).toEqual(["pypi.org", "files.pythonhosted.org"]);
    expect(neededSites("all good")).toEqual([]);
  });
});

describe("live progress", () => {
  it("reads tokens, cost and tool calls from Claude's logs, counting each reply once", () => {
    const task = store.update(create().id, { worktree: "/w/t1", status: "running" });
    const dir = join(paths.account("claude", "main"), "projects", "-w-t1");
    mkdirSync(join(dir, "s1", "subagents"), { recursive: true });
    const reply = (id: string, tool: Record<string, unknown>) =>
      JSON.stringify({
        type: "assistant",
        timestamp: "2026-12-10T10:00:00Z",
        message: {
          id,
          model: "claude-opus-5-5",
          usage: { input_tokens: 1_000_000, output_tokens: 100_000 },
          content: [{ type: "tool_use", name: "Bash", input: tool }],
        },
      });
    writeFileSync(
      join(dir, "s1.jsonl"),
      `${reply("m1", { command: "cd /w/t1/x && npm test" })}\n${reply("m1", { command: "ls" })}\n`,
    );
    writeFileSync(
      join(dir, "s1", "subagents", "agent-a.jsonl"),
      reply("m2", { file_path: "/w/t1/a.ts" }),
    );
    writeFileSync(join(dir, "s1", "subagents", "agent-a.meta.json"), '{"description":"Review"}');
    const live = liveUsage(task);
    expect(live).toMatchObject({ tokensIn: 2_000_000, tokensOut: 200_000 });
    expect(live?.costUsd).toBeCloseTo(2 * (4 + 2)); // $4 in + $2 out, per reply
    expect(live?.calls.map((c) => [c.detail, c.helper])).toContainEqual(["a.ts", "Review"]);
  });

  it("tracks a multi-step task's steps", () => {
    const task = store.update(
      create({ goal: "## Step 1: Real value screen\n\n## Step 2: Exit options" }).id,
      { status: "running" },
    );
    expect(stepProgress(task)?.steps.map((s) => s.state)).toEqual(["doing", "todo"]);
    expect(stepProgress(create())).toBeNull();
  });

  it("keeps finished steps after the working copy is gone and the branch is merged", () => {
    const task = create({ goal: "## Step 1: Real value screen\n\n## Step 2: Exit options" });
    const repo = loadProject("work", "api").repo;
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", repo, ...args], { stdio: "pipe" }).toString();
    git("checkout", "-q", "-b", `agent/${task.id}`);
    writeFileSync(join(repo, "b.ts"), "b\n");
    git("add", ".");
    git("commit", "-q", "-m", "Step 1: real value screen");
    git("checkout", "-q", "-");
    const done = store.update(task.id, { status: "done", branch: `agent/${task.id}` });
    expect(stepProgress(done)?.steps.map((s) => s.state)).toEqual(["done", "todo"]);
    git("merge", "-q", "--no-ff", "-m", "Merge", `agent/${task.id}`);
    expect(stepProgress(done)?.steps.map((s) => s.state)).toEqual(["done", "todo"]);
  });
});

describe("message the agent", () => {
  it("pauses after the current action, passes your message on and continues the same session", async () => {
    const task = create();
    const calls: RunOptions[] = [];
    const runner: Runner = {
      async run(opts) {
        calls.push(opts);
        if (calls.length === 1) {
          store.sendToAgent(task.id, "use the v6 API", "sonnet");
          // The engine notices within a poll; the agent pauses at its next safe point.
          for (let i = 0; i < 50 && !opts.pauseWanted?.(); i++)
            await new Promise((r) => setTimeout(r, 10));
          return {
            ok: false,
            paused: true,
            sessionId: "s1",
            summary: "paused",
            costUsd: 0,
            tokensIn: 0,
            tokensOut: 0,
          };
        }
        return { ok: true, summary: "done", costUsd: 0, tokensIn: 0, tokensOut: 0 };
      },
    };
    const done = await runClaimed(task.id, { claude: runner, codex: runner } as Runners);
    expect(done.status).toBe("done");
    expect(calls[1]).toMatchObject({ resume: "s1", model: "sonnet" });
    expect(calls[1]?.prompt).toContain("use the v6 API");
    expect(store.get(task.id)?.nudge).toBeNull();
    expect(
      store.events(task.id).some((e) => e.type === "you" && e.message === "use the v6 API"),
    ).toBe(true);
  });

  it("gives a message sent before the start along with the task", async () => {
    const task = create();
    store.sendToAgent(task.id, "start with the tests");
    const { runners, prompts } = runnerReplying(["done"]);
    await runClaimed(task.id, runners);
    expect(prompts[0]?.prompt).toContain("start with the tests");
    expect(prompts[0]?.resume).toBeUndefined();
  });

  it("refuses an empty message and stopped tasks", () => {
    const task = create();
    expect(() => store.sendToAgent(task.id, "  ")).toThrow(/Write a message/);
    store.update(task.id, { status: "cancelled" });
    expect(() => store.sendToAgent(task.id, "hi")).toThrow(/stopped/);
  });

  it("resumes a Claude session by id", () => {
    expect(buildClaudeArgs("hi", false, null, false, [], undefined, "s1")).toEqual(
      expect.arrayContaining(["--resume", "s1"]),
    );
  });
});

describe("worker restart", () => {
  it("continues the agent's own session instead of starting fresh", async () => {
    const task = create();
    store.update(task.id, { worktree: null });
    const wtPath = join(paths.worktrees(), task.id);
    const dir = join(
      paths.account("claude", "main"),
      "projects",
      wtPath.replace(/[^a-zA-Z0-9]/g, "-"),
    );
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "sess-9.jsonl"), "");
    store.event(task.id, "log", "Worker stopped mid-task: picked up again where it left off");
    const { runners, prompts } = runnerReplying(["done"]);
    await runClaimed(task.id, runners);
    expect(prompts[0]).toMatchObject({ resume: "sess-9" });
    expect(prompts[0]?.prompt).toContain("carry on".replace("c", "C"));
  });
});

describe("messages after the task is done", () => {
  it("answers about merged work in the same branch without changing anything", async () => {
    const { runners, prompts } = runnerReplying(["built it", "because it's simple"]);
    const task = create();
    await runClaimed(task.id, runners);
    store.review(task.id, "accepted");
    const reopened = store.sendToAgent(task.id, "why this way?");
    expect(reopened).toMatchObject({ status: "queued", followUp: true });
    const done = await runClaimed(task.id, runners);
    expect(done).toMatchObject({
      status: "done",
      review: "accepted",
      followUp: false,
      nudge: null,
    });
    expect(prompts[1]).toMatchObject({ readOnly: true });
    expect(prompts[1]?.prompt).toContain("why this way?");
  });

  it("makes a change before you accept, then asks for your review again", async () => {
    const task = create();
    const first = runnerReplying(["built it"]);
    await runClaimed(task.id, first.runners);
    store.sendToAgent(task.id, "also add a README");
    const runner: Runner = {
      async run(opts) {
        writeFileSync(join(opts.cwd, "README.md"), "hi\n");
        return { ok: true, summary: "added", costUsd: 0, tokensIn: 0, tokensOut: 0 };
      },
    };
    const done = await runClaimed(task.id, { claude: runner, codex: runner } as Runners);
    expect(done).toMatchObject({ status: "done", review: null });
    expect(store.events(task.id).some((e) => e.message.includes("review it again"))).toBe(true);
  });

  it("doesn't wait behind new work in the project", () => {
    const busy = create();
    store.claim(busy.id);
    const old = create();
    store.update(old.id, { status: "done" });
    store.sendToAgent(old.id, "question");
    expect(store.claimNext(() => 1)?.id).toBe(old.id);
  });
});

describe("pasted images", () => {
  it("saves images for the task and tells the agent where they are", () => {
    const png = { type: "image/png", bytes: new Uint8Array([137, 80, 78, 71]) };
    const [file = ""] = saveImages("t1", [png]);
    expect(file.startsWith(paths.uploads("t1"))).toBe(true);
    expect(existsSync(file)).toBe(true);
    expect(withImages("look at this", [file])).toContain(`look at this\n\nImages I pasted`);
    expect(withImages("hi", [])).toBe("hi");
    expect(() => saveImages("t1", [{ type: "text/html", bytes: png.bytes }])).toThrow("Only PNG");
    expect(() =>
      saveImages("t1", [{ type: "image/png", bytes: new Uint8Array(6 * 1024 * 1024) }]),
    ).toThrow("under 5 MB");
  });

  it("lets the agent read the uploads folder", () => {
    const args = buildClaudeArgs("p", false, null, false, [], undefined, undefined, ["/u/t1"]);
    expect(args.join(" ")).toContain("--add-dir /u/t1");
  });
});
