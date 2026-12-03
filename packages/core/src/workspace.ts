import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addExcludes, git } from "./git.ts";
import { paths } from "./paths.ts";

/** Per-task scratch folder inside the worktree (plan, progress); git-excluded. */
export const TASK_DIR = ".task";

export interface Worktree {
  dir: string;
  branch: string;
}

/** Create (or reuse) the task's worktree on branch agent/<taskId>, based on the repo's HEAD. */
export function createWorktree(repo: string, taskId: string): Worktree {
  const dir = join(paths.worktrees(), taskId);
  const branch = `agent/${taskId}`;
  if (!existsSync(dir)) {
    mkdirSync(paths.worktrees(), { recursive: true });
    git(repo, ["worktree", "add", "-q", "-b", branch, dir, "HEAD"]);
  }
  addExcludes(dir, [`/${TASK_DIR}/`]);
  mkdirSync(join(dir, TASK_DIR), { recursive: true });
  const baseFile = join(dir, TASK_DIR, "base");
  if (!existsSync(baseFile)) writeFileSync(baseFile, git(dir, ["rev-parse", "HEAD"]));
  return { dir, branch };
}

/** Where a task's merged MCP config goes: next to its worktree, never inside it. */
export function mcpConfigFile(worktreeDir: string): string {
  return `${worktreeDir}.mcp.json`;
}

export function removeWorktree(
  repo: string,
  dir: string,
  opts: { deleteBranch?: string } = {},
): void {
  if (existsSync(dir)) git(repo, ["worktree", "remove", "--force", dir]);
  else git(repo, ["worktree", "prune"]);
  rmSync(mcpConfigFile(dir), { force: true });
  if (opts.deleteBranch) git(repo, ["branch", "-D", opts.deleteBranch]);
}

function base(dir: string): string {
  return readFileSync(join(dir, TASK_DIR, "base"), "utf8").trim();
}

function untracked(dir: string): string[] {
  return git(dir, ["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean);
}

export interface DiffState {
  /** Files changed since the task started (committed or not), including new files. */
  files: string[];
  /** Changes whenever the worktree content or HEAD changes; equal hashes mean no progress. */
  hash: string;
}

export function diffState(dir: string): DiffState {
  const fresh = untracked(dir);
  const changed = git(dir, ["diff", "--name-only", base(dir)])
    .split("\n")
    .filter(Boolean);
  const hash = createHash("sha256")
    .update(git(dir, ["rev-parse", "HEAD"]))
    .update(git(dir, ["diff", "HEAD"]));
  for (const file of fresh) hash.update(`\0${file}\0`).update(readFileSync(join(dir, file)));
  return { files: [...new Set([...changed, ...fresh])].sort(), hash: hash.digest("hex") };
}

export function isTestFile(path: string): boolean {
  return /(^|\/)(tests?|__tests__)\//.test(path) || /\.(test|spec)\.[^/]+$/.test(path);
}

/** Existing test files the task modified or deleted, as "M path" / "D path". */
export function touchedTestFiles(dir: string): string[] {
  return git(dir, ["diff", "--name-status", "--no-renames", base(dir)])
    .split("\n")
    .map((line) => line.split("\t"))
    .filter(([status, file]) => status && file && status !== "A" && isTestFile(file))
    .map(([status, file]) => `${status} ${file}`);
}
