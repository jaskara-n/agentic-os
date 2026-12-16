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
  // A finished task's copy was cleaned up, but its branch stays: open that again.
  const reopened = !existsSync(dir) && branchExists(repo, branch);
  if (!existsSync(dir)) {
    mkdirSync(paths.worktrees(), { recursive: true });
    if (reopened) git(repo, ["worktree", "add", "-q", dir, branch]);
    else git(repo, ["worktree", "add", "-q", "-b", branch, dir, "HEAD"]);
  }
  addExcludes(dir, [`/${TASK_DIR}/`]);
  mkdirSync(join(dir, TASK_DIR), { recursive: true });
  const baseFile = join(dir, TASK_DIR, "base");
  if (!existsSync(baseFile)) {
    // Reopened: the work started where the branch left your code (or at its tip, once merged).
    const start = reopened
      ? git(repo, ["merge-base", "HEAD", branch])
      : git(dir, ["rev-parse", "HEAD"]);
    writeFileSync(baseFile, start);
  }
  return { dir, branch };
}

function branchExists(repo: string, branch: string): boolean {
  try {
    git(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
    return true;
  } catch {
    return false;
  }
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

/**
 * Commit anything the agent left uncommitted (as you: your git identity, no agent trailers),
 * then delete the working copy. The branch keeps all the work. Returns false if it was kept.
 */
export function archiveWorktree(repo: string, dir: string, message: string): boolean {
  try {
    if (existsSync(dir) && git(dir, ["status", "--porcelain"])) {
      git(dir, ["add", "-A"]);
      git(dir, ["commit", "-q", "-m", message]);
    }
    removeWorktree(repo, dir);
    return true;
  } catch {
    return false;
  }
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

/**
 * Existing test files the task deleted, or edited in a way that removed or changed lines, as
 * "M path" / "D path". Only adding new tests to an existing file is not flagged.
 */
export function touchedTestFiles(dir: string): string[] {
  const removed = new Map(
    git(dir, ["diff", "--numstat", "--no-renames", base(dir)])
      .split("\n")
      .map((line) => line.split("\t"))
      .map(([, deleted, file]) => [file, deleted] as const),
  );
  return git(dir, ["diff", "--name-status", "--no-renames", base(dir)])
    .split("\n")
    .map((line) => line.split("\t"))
    .filter(([status, file]) => status && file && status !== "A" && isTestFile(file))
    .filter(([status, file]) => status === "D" || removed.get(file) !== "0")
    .map(([status, file]) => `${status} ${file}`);
}

export interface Deletions {
  /** Files that existed when the task started and are gone now (tests are flagged separately). */
  files: string[];
  linesRemoved: number;
  linesAdded: number;
}

/** What the task deleted since it started, committed or not. */
export function deletions(dir: string): Deletions {
  const out: Deletions = { files: [], linesRemoved: 0, linesAdded: 0 };
  for (const line of git(dir, ["diff", "--numstat", "--no-renames", base(dir)]).split("\n")) {
    const [added, removed] = line.split("\t");
    out.linesAdded += Number(added) || 0;
    out.linesRemoved += Number(removed) || 0;
  }
  out.files = git(dir, ["diff", "--name-only", "--diff-filter=D", "--no-renames", base(dir)])
    .split("\n")
    .filter((f) => f && !isTestFile(f));
  return out;
}

/**
 * A plain-words warning when the task deleted files, or removed much more than it added
 * (over `maxRemoved` lines and twice what it added). Null when nothing looks off.
 */
export function deletionWarning(d: Deletions, maxRemoved = 200): string | null {
  const parts: string[] = [];
  if (d.files.length > 0) {
    const shown = d.files.slice(0, 5).join(", ");
    const more = d.files.length > 5 ? ` and ${d.files.length - 5} more` : "";
    parts.push(`deleted ${d.files.length} file${d.files.length === 1 ? "" : "s"}: ${shown}${more}`);
  }
  if (d.linesRemoved > maxRemoved && d.linesRemoved > 2 * d.linesAdded) {
    parts.push(`removed ${d.linesRemoved} lines but added only ${d.linesAdded}`);
  }
  return parts.length > 0 ? `This task ${parts.join(", and ")}. Check that was intended.` : null;
}

/**
 * Merge a task's branch into the branch the code folder has checked out, with a merge commit.
 * Refuses when the folder has uncommitted changes; on a conflict nothing changes.
 * Returns the merge commit, or null when the branch adds nothing.
 */
export function mergeTaskBranch(repo: string, branch: string, message: string): string | null {
  if (git(repo, ["status", "--porcelain", "--untracked-files=no"])) {
    throw new Error(`${repo} has uncommitted changes. Commit or stash them, then accept again.`);
  }
  if (git(repo, ["rev-list", "--count", `HEAD..${branch}`]) === "0") return null;
  try {
    git(repo, ["merge", "--no-ff", "-q", "-m", message, branch]);
  } catch {
    try {
      git(repo, ["merge", "--abort"]);
    } catch {}
    throw new Error(
      `${branch} conflicts with your code. Nothing was merged: fix it by hand, or reject the task.`,
    );
  }
  return git(repo, ["rev-parse", "--short", "HEAD"]);
}
