import { describe, expect, it } from "vitest";
import { TaskStore } from "../src/tasks/store.ts";

const base = {
  title: "t",
  goal: "g",
  domain: "work",
  project: "api",
  agent: "claude",
  mode: "single",
} as const;

describe("TaskStore", () => {
  it("creates, claims and records events", () => {
    const store = new TaskStore(":memory:");
    const task = store.create(base);
    expect(task.status).toBe("queued");
    expect(task.maxIterations).toBe(1);
    const claimed = store.claimNext();
    expect(claimed?.id).toBe(task.id);
    expect(claimed?.status).toBe("running");
    expect(store.claimNext()).toBeUndefined();
    expect(store.events(task.id).map((e) => e.message)).toEqual(["queued", "running"]);
  });

  it("cancels unclaimed tasks immediately on stop, flags running ones", () => {
    const store = new TaskStore(":memory:");
    const queued = store.create(base);
    expect(store.requestStop(queued.id).status).toBe("cancelled");
    const running = store.create({ ...base, mode: "loop", maxIterations: 3 });
    store.claimNext();
    const stopped = store.requestStop(running.id);
    expect(stopped.status).toBe("running");
    expect(stopped.stopRequested).toBe(true);
    expect(stopped.maxIterations).toBe(3);
  });
});
