import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildPrompt, PLAN_TEMPLATE, runTask } from "../src/engine.ts";
import { addProject, initHome } from "../src/memory/init.ts";
import type { Notifier } from "../src/notify/types.ts";
import type { Runner, Runners, RunOptions, RunResult } from "../src/runners/types.ts";
import { TaskStore } from "../src/tasks/store.ts";
import type { NewTask } from "../src/tasks/types.ts";
import { tempHome, tempRepo } from "./helpers.ts";

type Step = (
  opts: RunOptions,
  call: number,
) => Partial<RunResult> | undefined | Promise<Partial<RunResult>>;

function fakeRunner(step: Step) {
  const prompts: string[] = [];
  const runner: Runner = {
    async run(opts) {
      prompts.push(opts.prompt);
      const out = await step(opts, prompts.length);
      return {
        ok: true,
        summary: "did it",
        costUsd: 0.1,
        tokensIn: 10,
        tokensOut: 5,
        ...(out ?? {}),
      };
    },
  };
  return { runners: { claude: runner, codex: runner } as Runners, prompts };
}

let store: TaskStore;
let notes: string[];
const notify: Notifier = { send: async (t) => void notes.push(t) };
const fast = { pollMs: 10 };

beforeEach(() => {
  tempHome();
  initHome();
  addProject("work", "api", tempRepo({ "src/a.ts": "a\n", "test/a.test.ts": "t\n" }));
  store = new TaskStore(":memory:");
  notes = [];
});

function claimed(input: Partial<NewTask> = {}) {
  const task = store.create({
    title: "t",
    goal: "make it work",
    domain: "work",
    project: "api",
    agent: "claude",
    mode: "single",
    ...input,
  });
  const claim = store.claim(task.id);
  if (!claim) throw new Error("not claimed");
  return claim;
}

const touch = (opts: RunOptions, call: number) =>
  appendFileSync(join(opts.cwd, "src/a.ts"), `${call}\n`);

describe("runTask", () => {
  it("single run without a check is done after one run", async () => {
    const { runners, prompts } = fakeRunner((opts, n) => {
      touch(opts, n);
    });
    const done = await runTask(store, claimed(), runners, notify, fast);
    expect(done).toMatchObject({
      status: "done",
      iterations: 1,
      costUsd: 0.1,
      tokensIn: 10,
      branch: `agent/${done.id}`,
    });
    expect(prompts[0]).toContain("# Task\n\nmake it work");
    expect(store.events(done.id).some((e) => e.message.includes("Changed files: src/a.ts"))).toBe(
      true,
    );
    expect(notes[0]).toContain("done");
  });

  it("loops until the check passes, feeding back progress and check output", async () => {
    const { runners, prompts } = fakeRunner((opts, n) => {
      touch(opts, n);
      mkdirSync(join(opts.cwd, ".task"), { recursive: true });
      appendFileSync(join(opts.cwd, ".task/progress.md"), `run ${n}\n`);
      if (n === 3) writeFileSync(join(opts.cwd, "ok"), "");
      return {};
    });
    const task = claimed({
      mode: "loop",
      maxIterations: 5,
      checkCmd: "test -f ok || { echo not yet; exit 1; }",
    });
    const done = await runTask(store, task, runners, notify, fast);
    expect(done).toMatchObject({ status: "done", iterations: 3 });
    expect(prompts[1]).toContain("# Progress so far\n\nrun 1");
    expect(prompts[1]).toContain("not yet");
    expect(
      store
        .events(done.id)
        .filter((e) => e.type === "check")
        .map((e) => e.message.split("\n")[0]),
    ).toEqual(["failed:", "failed:", "passed"]);
  });

  it("stops when the budget is used up", async () => {
    const { runners } = fakeRunner((opts, n) => {
      touch(opts, n);
      return { costUsd: 0.6 };
    });
    const task = claimed({ mode: "loop", maxIterations: 5, checkCmd: "false", budgetUsd: 1 });
    const done = await runTask(store, task, runners, notify, fast);
    expect(done.status).toBe("failed");
    expect(done.iterations).toBe(2);
    expect(done.error).toMatch(/budget \$1 exceeded/);
  });

  it("stops when nothing changes for 2 iterations", async () => {
    const { runners } = fakeRunner(() => ({}));
    const task = claimed({ mode: "loop", maxIterations: 5, checkCmd: "false" });
    const done = await runTask(store, task, runners, notify, fast);
    expect(done).toMatchObject({ status: "failed", iterations: 2 });
    expect(done.error).toMatch(/no progress/);
  });

  it("fails after max iterations", async () => {
    const { runners } = fakeRunner((opts, n) => {
      touch(opts, n);
    });
    const done = await runTask(
      store,
      claimed({ mode: "loop", maxIterations: 3, checkCmd: "false" }),
      runners,
      notify,
      fast,
    );
    expect(done).toMatchObject({ status: "failed", iterations: 3 });
    expect(done.error).toMatch(/after 3 iterations/);
  });

  it("aborts a running agent when stop is requested", async () => {
    let id = "";
    const { runners } = fakeRunner(
      (opts) =>
        new Promise((resolve) => {
          opts.signal?.addEventListener("abort", () => resolve({ ok: false, summary: "aborted" }));
          store.requestStop(id);
        }),
    );
    const task = claimed({ mode: "loop", maxIterations: 5, checkCmd: "false" });
    id = task.id;
    const done = await runTask(store, task, runners, notify, fast);
    expect(done.status).toBe("cancelled");
    expect(done.iterations).toBe(1);
  });

  it("does not start when stop was requested before the first iteration", async () => {
    const { runners, prompts } = fakeRunner(() => ({}));
    const task = claimed();
    store.update(task.id, { stopRequested: true });
    expect((await runTask(store, task, runners, notify, fast)).status).toBe("cancelled");
    expect(prompts).toHaveLength(0);
  });

  it("plan gate: plans read-only, waits for approval, then runs with the plan", async () => {
    const readOnly: boolean[] = [];
    const { runners, prompts } = fakeRunner((opts, n) => {
      readOnly.push(opts.readOnly ?? false);
      if (n === 1) return { summary: "## Goal (1 line)\nfix\n## Done when\n- page shows it" };
      touch(opts, n);
      return {};
    });
    const task = claimed({ planGate: true });
    const planned = await runTask(store, task, runners, notify, fast);
    expect(planned).toMatchObject({
      status: "awaiting_approval",
      plan: "## Goal (1 line)\nfix\n## Done when\n- page shows it",
      iterations: 0,
    });
    expect(prompts[0]).toContain(PLAN_TEMPLATE);
    expect(notes[0]).toContain("aos task approve");

    store.approvePlan(task.id);
    const again = store.claimNext();
    if (!again) throw new Error("not requeued");
    const done = await runTask(store, again, runners, notify, fast);
    expect(done.status).toBe("done");
    expect(readOnly).toEqual([true, false]);
    expect(prompts[1]).toContain("# Approved plan\n\n## Goal (1 line)\nfix");
    expect(prompts[1]).toContain("# Done when\n\n- page shows it");
  });

  it("warns when existing test files are changed", async () => {
    const { runners } = fakeRunner((opts) => {
      writeFileSync(join(opts.cwd, "test/a.test.ts"), "");
    });
    const done = await runTask(store, claimed(), runners, notify, fast);
    expect(store.events(done.id).find((e) => e.type === "warning")?.message).toContain(
      "M test/a.test.ts",
    );
    expect(notes.some((n) => n.includes("warning"))).toBe(true);
  });

  it("fails cleanly for an unknown project", async () => {
    const { runners } = fakeRunner(() => ({}));
    const done = await runTask(store, claimed({ project: "nope" }), runners, notify, fast);
    expect(done.status).toBe("failed");
    expect(done.error).toMatch(/Unknown project/);
  });
});

describe("proof", () => {
  it("keeps the proof, and without a check asks again until there is one", async () => {
    const { runners, prompts } = fakeRunner((opts, n) => {
      touch(opts, n);
      if (n === 2) writeFileSync(join(opts.cwd, ".task/verify.md"), "- [x] it works: ran it");
      return {};
    });
    const done = await runTask(
      store,
      claimed({ mode: "loop", maxIterations: 3 }),
      runners,
      notify,
      fast,
    );
    expect(done).toMatchObject({ status: "done", iterations: 2, proof: "- [x] it works: ran it" });
    expect(prompts[1]).toContain("You didn't write .task/verify.md");
  });

  it("gives the agent its own app port and the headless browser when asked", async () => {
    const seen: RunOptions[] = [];
    let mcp = "";
    const { runners, prompts } = fakeRunner((opts, n) => {
      seen.push(opts);
      mcp = readFileSync(String(opts.mcpConfig), "utf8");
      touch(opts, n);
      return {};
    });
    await runTask(store, claimed({ browser: "headless" }), runners, notify, fast);
    const port = seen[0]?.env?.PORT;
    expect(Number(port)).toBeGreaterThan(0);
    expect(prompts[0]).toContain(`http://localhost:${port}`);
    expect(mcp).toContain("aos-browser");
    expect(mcp).toContain(`http://localhost:${port}`);
    expect(seen[0]?.chrome).toBe(false);
  });
});

describe("buildPrompt", () => {
  it("puts stable context first and asks for progress notes", () => {
    const prompt = buildPrompt({
      task: { goal: "g", checkCmd: "npm test", plan: null },
      context: "CTX",
    });
    expect(prompt.indexOf("CTX")).toBeLessThan(prompt.indexOf("# Task"));
    expect(prompt).toContain("`npm test` must exit 0");
    expect(prompt).toContain(".task/verify.md");
    expect(prompt).not.toContain("Check it in a browser");
    expect(prompt).toContain(".task/progress.md");
  });
});
