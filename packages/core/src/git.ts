import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";

/** Run git in `cwd` and return trimmed stdout. Throws on non-zero exit. */
export function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function isRepo(dir: string): boolean {
  try {
    // Real paths on both sides: macOS reports /var as /private/var, for one.
    return realpathSync(git(dir, ["rev-parse", "--show-toplevel"])) === realpathSync(resolve(dir));
  } catch {
    return false;
  }
}

/** Add patterns to the repo's info/exclude (shared by all worktrees), so they are never committed. */
export function addExcludes(cwd: string, patterns: string[]): void {
  const infoDir = join(resolve(cwd, git(cwd, ["rev-parse", "--git-common-dir"])), "info");
  const file = join(infoDir, "exclude");
  const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
  const missing = patterns.filter((p) => !lines.includes(p));
  if (missing.length === 0) return;
  mkdirSync(infoDir, { recursive: true });
  const sep = lines.length > 0 && lines.at(-1) !== "" ? "\n" : "";
  appendFileSync(file, `${sep}${missing.join("\n")}\n`);
}
