import { describe, expect, it } from "vitest";
import { handleCommand } from "../src/notify/telegram.ts";
import { TaskStore } from "../src/tasks/store.ts";

describe("telegram commands", () => {
  it("lists, approves, stops and reports", () => {
    const store = new TaskStore(":memory:");
    const t = store.create({
      title: "fix",
      goal: "g",
      domain: "work",
      project: "api",
      agent: "claude",
      mode: "single",
    });
    expect(handleCommand(store, "/list")).toBe("Nothing running or waiting.");
    store.update(t.id, { status: "awaiting_approval", plan: "the plan" });
    expect(handleCommand(store, `/approve ${t.id}`)).toContain('no "Done when" checklist');
    store.update(t.id, { plan: "the plan\n## Done when\n- it works" });
    expect(handleCommand(store, "/list")).toContain(`${t.id} awaiting_approval work/api: fix`);
    expect(handleCommand(store, `/status ${t.id}`)).toContain("the plan");
    expect(handleCommand(store, `/approve ${t.id}`)).toBe(`${t.id}: queued`);
    expect(handleCommand(store, `/stop ${t.id}`)).toContain("cancelled");
    expect(handleCommand(store, "/stop zzz")).toBe("No task zzz");
    expect(handleCommand(store, "hello")).toMatch(/^Commands/);
  });
});
