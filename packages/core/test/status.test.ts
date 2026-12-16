import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runEvals } from "../src/evals.ts";
import { addProject, initHome } from "../src/memory/init.ts";
import { paths } from "../src/paths.ts";
import type { Runner, Runners } from "../src/runners/types.ts";
import { evalHistory, systemStatus } from "../src/system.ts";
import { TaskStore } from "../src/tasks/store.ts";
import { startWorker } from "../src/worker.ts";
import { tempHome, tempRepo } from "./helpers.ts";

const notify = { send: async () => {} };
let store: TaskStore;
let home: string;

beforeEach(() => {
  home = tempHome();
  initHome();
  store = new TaskStore(":memory:");
  vi.stubEnv("AOS_TELEGRAM_TOKEN", "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("workers", () => {
  it("records heartbeats and marks stale workers offline", () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T00:00:00Z") });
    store.heartbeat("w1", "box", 0);
    vi.setSystemTime(Date.parse("2026-01-01T00:00:20Z"));
    store.heartbeat("w1", "box", 2);
    vi.setSystemTime(Date.parse("2026-01-01T00:00:45Z"));
    store.heartbeat("w2", "box", 0);
    expect(store.listWorkers()).toEqual([
      {
        id: "w1",
        host: "box",
        startedAt: "2026-01-01T00:00:00.000Z",
        lastSeen: "2026-01-01T00:00:20.000Z",
        running: 2,
        online: true,
      },
      expect.objectContaining({ id: "w2", online: true }),
    ]);
    vi.setSystemTime(Date.parse("2026-01-01T00:01:00Z"));
    expect(store.listWorkers().map((w) => w.online)).toEqual([false, true]);
    store.removeWorker("w1");
    expect(store.listWorkers().map((w) => w.id)).toEqual(["w2"]);
  });

  it("startWorker heartbeats while running and removes itself on shutdown", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const runners = {} as Runners;
    const worker = startWorker({ store, runners, notify, pollMs: 10 });
    expect(store.listWorkers()).toHaveLength(1);
    expect(store.listWorkers()[0]?.online).toBe(true);
    process.emit("SIGINT");
    await worker;
    expect(store.listWorkers()).toEqual([]);
    log.mockRestore();
  });
});

describe("systemStatus", () => {
  it("reports home, logins in use, telegram and memory issues", () => {
    addProject("work", "api", tempRepo());
    addProject("personal", "blog", tempRepo(), { agent: "codex" });
    writeFileSync(join(paths.domain("work"), "area.yaml"), "accounts: { claude: team }\n");
    const teamDir = paths.account("claude", "team");
    mkdirSync(teamDir, { recursive: true });
    writeFileSync(join(teamDir, ".claude.json"), JSON.stringify({ oauthAccount: { id: 1 } }));
    writeFileSync(join(home, "core/core.md"), "x\n".repeat(41));
    vi.stubEnv("AOS_TELEGRAM_TOKEN", "t");
    vi.stubEnv("AOS_TELEGRAM_CHAT_ID", "1");
    store.heartbeat("w1", "box", 1);

    const status = systemStatus(store);
    expect(status.home).toBe(home);
    expect(status.workers.map((w) => w.id)).toEqual(["w1"]);
    expect(
      status.logins.map((l) => `${l.agent}/${l.account}:${l.loggedIn}:${l.usedBy.join("+")}`),
    ).toEqual(["claude/team:true:api+work area", "codex/main:false:blog"]);
    expect(status.logins[1]).toMatchObject({
      configDir: paths.account("codex", "main"),
      loginCommand: "npm run aos -- login codex",
    });
    expect(status.telegram.configured).toBe(true);
    expect(status.memoryIssues).toBe(1);
  });
});

describe("evalHistory", () => {
  it("persists every eval run, newest first", async () => {
    addProject("work", "api", tempRepo());
    mkdirSync(join(home, "evals"));
    writeFileSync(
      join(home, "evals/a.yaml"),
      "name: smoke\ndomain: work\nproject: api\ngoal: g\ncheck: test -f README.md\nruns: 2\n",
    );
    let calls = 0;
    const runner: Runner = {
      run: async () => ({
        ok: ++calls !== 2,
        summary: "s",
        costUsd: 0.5,
        tokensIn: 0,
        tokensOut: 0,
      }),
    };
    const runners = { claude: runner, codex: runner };
    await runEvals(store, runners, notify);
    await runEvals(store, runners, notify);
    const history = evalHistory(store);
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ name: "smoke", runs: 2, costUsd: 1 });
    expect(history[1]).toMatchObject({ passed: 1, allPassed: false });
    expect(history[0]).toMatchObject({ passed: 2, allPassed: true });
    expect(history.map((r) => r.startedAt)).toEqual(
      history
        .map((r) => r.startedAt)
        .sort()
        .reverse(),
    );
  });
});
