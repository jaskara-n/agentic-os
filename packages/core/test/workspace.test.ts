import { execFileSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createWorktree,
  diffState,
  isTestFile,
  removeWorktree,
  touchedTestFiles,
} from "../src/workspace.ts";
import { tempHome, tempRepo } from "./helpers.ts";

beforeEach(() => {
  tempHome();
});

describe("workspace", () => {
  it("creates a worktree on agent/<id>, tracks changes, removes it", () => {
    const repo = tempRepo({ "src/a.ts": "a\n", "test/a.test.ts": "t\n", "src/b.spec.js": "s\n" });
    const wt = createWorktree(repo, "abc123");
    expect(wt.branch).toBe("agent/abc123");
    expect(createWorktree(repo, "abc123")).toEqual(wt);
    const branch = execFileSync("git", ["branch", "--show-current"], {
      cwd: wt.dir,
      encoding: "utf8",
    }).trim();
    expect(branch).toBe("agent/abc123");

    const clean = diffState(wt.dir);
    expect(clean.files).toEqual([]);
    writeFileSync(join(wt.dir, ".task/progress.md"), "notes"); // excluded: not progress
    expect(diffState(wt.dir).hash).toBe(clean.hash);

    writeFileSync(join(wt.dir, "src/a.ts"), "changed\n");
    writeFileSync(join(wt.dir, "new.ts"), "new\n");
    const changed = diffState(wt.dir);
    expect(changed.files).toEqual(["new.ts", "src/a.ts"]);
    expect(changed.hash).not.toBe(clean.hash);
    writeFileSync(join(wt.dir, "new.ts"), "newer\n");
    expect(diffState(wt.dir).hash).not.toBe(changed.hash);

    expect(touchedTestFiles(wt.dir)).toEqual([]);
    writeFileSync(join(wt.dir, "test/a.test.ts"), "t\nmore tests\n");
    expect(touchedTestFiles(wt.dir)).toEqual([]);
    writeFileSync(join(wt.dir, "test/a.test.ts"), "weakened\n");
    rmSync(join(wt.dir, "src/b.spec.js"));
    writeFileSync(join(wt.dir, "test/new.test.ts"), "added is fine\n");
    expect(touchedTestFiles(wt.dir)).toEqual(["D src/b.spec.js", "M test/a.test.ts"]);

    removeWorktree(repo, wt.dir);
    expect(existsSync(wt.dir)).toBe(false);
  });

  it("detects test file paths", () => {
    for (const p of [
      "test/x.ts",
      "a/tests/x.py",
      "src/__tests__/x.js",
      "x.test.ts",
      "a/b.spec.tsx",
    ]) {
      expect(isTestFile(p), p).toBe(true);
    }
    for (const p of ["src/testing.ts", "latest/x.ts", "spec.md", "contest.ts"]) {
      expect(isTestFile(p), p).toBe(false);
    }
  });
});
