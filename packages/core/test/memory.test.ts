import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { countLines } from "../src/memory/caps.ts";
import { addProject, initHome } from "../src/memory/init.ts";
import { lintMemory, lintText } from "../src/memory/lint.ts";
import { listDomains, listProjects, loadProject } from "../src/memory/project.ts";
import { tempHome } from "./helpers.ts";

let home: string;
beforeEach(() => {
  home = tempHome();
});

describe("initHome / addProject", () => {
  it("creates the layout and never overwrites", () => {
    initHome();
    const you = join(home, "core/you.md");
    writeFileSync(you, "mine\n");
    initHome();
    expect(readFileSync(you, "utf8")).toBe("mine\n");
    expect(existsSync(join(home, "core/.git"))).toBe(true);
    expect(existsSync(join(home, "domains/work/.git"))).toBe(true);
    expect(listDomains()).toEqual(["personal", "work"]);
    expect(lintMemory()).toEqual([]);
  });

  it("adds a project idempotently with a valid project.yaml", () => {
    initHome();
    const dir = addProject("work", "api", "/tmp/api", { agent: "codex", check: "npm test" });
    writeFileSync(join(dir, "index.md"), "# custom\n");
    addProject("work", "api", "/elsewhere");
    expect(readFileSync(join(dir, "index.md"), "utf8")).toBe("# custom\n");
    expect(loadProject("work", "api")).toEqual({
      repo: "/tmp/api",
      agent: "codex",
      check: "npm test",
    });
    for (const f of ["boot.md", "log.md", "decisions", "wiki", "notes"])
      expect(existsSync(join(dir, f))).toBe(true);
    expect(listProjects("work")).toEqual(["api"]);
  });

  it("rejects an invalid project.yaml", () => {
    const dir = addProject("work", "api", "/tmp/api");
    writeFileSync(join(dir, "project.yaml"), "agent: gemini\n");
    expect(() => loadProject("work", "api")).toThrow(/Invalid/);
  });
});

describe("lint", () => {
  it("counts lines", () => {
    expect(countLines("")).toBe(0);
    expect(countLines("a\nb\n")).toBe(2);
    expect(countLines("a\nb")).toBe(2);
  });

  it("enforces per-file caps", () => {
    const lines = (n: number) => "x\n".repeat(n);
    expect(lintText("core/core.md", lines(40))).toEqual([]);
    expect(lintText("core/core.md", lines(41))[0]?.message).toBe("41 lines (max 40)");
    expect(lintText("core/you.md", lines(51))).toHaveLength(1);
    expect(lintText("domains/work/domain.md", lines(31))).toHaveLength(1);
    expect(lintText("domains/work/projects/a/index.md", lines(100))).toEqual([]);
    expect(lintText("domains/work/projects/a/wiki/x.md", lines(201))).toHaveLength(1);
    expect(lintText("domains/work/projects/a/project.yaml", lines(500))).toEqual([]);
  });

  it("flags hidden unicode", () => {
    expect(lintText("core/you.md", "ok\nzero​width\n")[0]?.message).toBe(
      "line 2: hidden Unicode character U+200B",
    );
    expect(lintText("a.yaml", "x: ‮evil")).toHaveLength(1);
    expect(lintText("a.md", "tag \u{E0041}")).toHaveLength(1);
    expect(lintText("a.md", "café — fine")).toEqual([]);
  });

  it("checks the always-loaded total per project", () => {
    initHome();
    const dir = addProject("work", "api", "/tmp/api");
    writeFileSync(join(home, "core/core.md"), "x\n".repeat(40));
    writeFileSync(join(home, "core/you.md"), "x\n".repeat(50));
    writeFileSync(join(home, "domains/work/domain.md"), "x\n".repeat(30));
    writeFileSync(join(dir, "index.md"), "x\n".repeat(90));
    expect(lintMemory()).toEqual([
      {
        path: "domains/work/projects/api/index.md",
        message: "always-loaded total 210 lines (max 200)",
      },
    ]);
  });
});
