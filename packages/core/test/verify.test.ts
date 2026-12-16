import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { addProject, initHome } from "../src/memory/init.ts";
import { getMetrics } from "../src/metrics.ts";
import { paths } from "../src/paths.ts";
import { doneWhen } from "../src/plan.ts";
import { isExternalTool } from "../src/runners/types.ts";
import { TaskStore } from "../src/tasks/store.ts";
import { keepScreenshots, resolveBrowser, screenshotFile, screenshots } from "../src/verify.ts";
import { tempHome, tempRepo } from "./helpers.ts";

beforeEach(() => {
  tempHome();
  initHome();
  addProject("work", "web", tempRepo());
});

describe("doneWhen", () => {
  it("reads the checklist under ## Done when, and nothing else", () => {
    const plan =
      "## Goal\n- not this\n## Done when\n- [ ] page loads\n2. `npm test` passes\nprose\n## Risks\n- x";
    expect(doneWhen(plan)).toEqual(["page loads", "`npm test` passes"]);
    expect(doneWhen("## Goal\nfix")).toEqual([]);
    expect(doneWhen(null)).toEqual([]);
  });
});

describe("resolveBrowser", () => {
  const task = { domain: "work", project: "web", agent: "claude" as const };

  it("narrowest setting wins, default none", () => {
    expect(resolveBrowser(task)).toEqual({ browser: "none", from: "default" });
    writeFileSync(join(paths.domain("work"), "area.yaml"), "browser: headless\n");
    expect(resolveBrowser(task)).toEqual({ browser: "headless", from: "area" });
    const file = join(paths.project("work", "web"), "project.yaml");
    writeFileSync(file, `repo: ${tempRepo()}\nbrowser: chrome\n`);
    expect(resolveBrowser(task)).toEqual({ browser: "chrome", from: "project" });
    expect(resolveBrowser({ ...task, browser: "none" })).toEqual({ browser: "none", from: "task" });
  });

  it("gives Codex the headless browser when Chrome is asked for", () => {
    expect(resolveBrowser({ ...task, agent: "codex", browser: "chrome" }).browser).toBe("headless");
  });
});

describe("screenshots", () => {
  it("copies images out of the worktree and serves only those", () => {
    const wt = tempRepo();
    mkdirSync(join(wt, ".task/shots/sub"), { recursive: true });
    writeFileSync(join(wt, ".task/shots/home.png"), "x");
    writeFileSync(join(wt, ".task/shots/sub/b.jpg"), "x");
    writeFileSync(join(wt, ".task/shots/notes.txt"), "x");
    expect(keepScreenshots(wt, "abc12345")).toBe(2);
    expect(screenshots("abc12345")).toEqual(["home.png", "sub_b.jpg"]);
    expect(screenshotFile("abc12345", "home.png")).toBe(join(paths.proof("abc12345"), "home.png"));
    expect(screenshotFile("abc12345", "../aos.db")).toBeNull();
  });
});

it("treats any browser as outside input", () => {
  expect(isExternalTool("mcp__aos-browser__browser_navigate")).toBe(true);
  expect(isExternalTool("mcp__claude-in-chrome__navigate")).toBe(true);
  expect(isExternalTool("WebFetch")).toBe(true);
});

describe("review", () => {
  it("only finished work can be reviewed, and success counts what you kept", () => {
    const store = new TaskStore(":memory:");
    const make = () =>
      store.create({
        title: "t",
        goal: "g",
        domain: "work",
        project: "web",
        agent: "claude",
        mode: "single",
      });
    const [a, b, c] = [make(), make(), make()];
    expect(() => store.review(a.id, "accepted")).toThrow("only finished work");
    for (const t of [a, b, c]) store.update(t.id, { status: "done" });
    store.review(a.id, "accepted");
    expect(store.review(b.id, "rejected", "ignored the spec")).toMatchObject({
      review: "rejected",
      reviewNote: "ignored the spec",
    });
    const { totals, byAccount } = getMetrics(store, 7);
    expect(totals).toMatchObject({
      accepted: 1,
      rejected: 1,
      toReview: 1,
      successRate: 0.5,
      checkPassRate: 1,
    });
    expect(byAccount[0]).toMatchObject({ key: "claude · main", accepted: 1, rejected: 1 });
  });
});
