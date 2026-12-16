import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { git } from "../git.ts";
import { aosHome } from "../paths.ts";

/** Folders under AOS_HOME that hold editable memory (everything else is state). */
const MEMORY_ROOTS = ["core", "domains"];

export interface MemoryFile {
  /** Path relative to AOS_HOME, e.g. "domains/work/projects/api/index.md". */
  path: string;
  lines: number;
}

/** Only memory documents are editable: no hidden folders (.git) and no other file types. */
const EDITABLE = /\.(md|ya?ml)$/;

function safeResolve(rel: string): string {
  const root = resolve(aosHome());
  const full = resolve(root, rel);
  const parts = relative(root, full).split(sep);
  if (
    !full.startsWith(root + sep) ||
    !MEMORY_ROOTS.includes(parts[0] ?? "") ||
    parts.some((p) => p.startsWith(".")) ||
    !EDITABLE.test(full)
  ) {
    throw new Error(`Not an editable memory file: ${rel}`);
  }
  return full;
}

export function listMemoryFiles(): MemoryFile[] {
  const out: MemoryFile[] = [];
  const walk = (dir: string) => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries.sort()) {
      if (name.startsWith(".")) continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(md|ya?ml)$/.test(name)) {
        out.push({
          path: relative(aosHome(), full),
          lines: readFileSync(full, "utf8").split("\n").length,
        });
      }
    }
  };
  for (const root of MEMORY_ROOTS) walk(join(aosHome(), root));
  return out;
}

export function readMemoryFile(rel: string): string {
  return readFileSync(safeResolve(rel), "utf8");
}

/**
 * Commit one memory file in the git repo that holds it (core/ or a domain), so every change
 * can be seen and undone. Best effort: a missing repo or git identity never blocks a save.
 */
export function commitMemory(file: string, message: string): string | null {
  try {
    // A deleted folder has no directory of its own left to run git in.
    let cwd = dirname(file);
    while (!existsSync(cwd)) cwd = dirname(cwd);
    git(cwd, ["add", "-A", "--", file]);
    git(cwd, ["commit", "-q", "-m", message, "--", file]);
    return git(cwd, ["rev-parse", "HEAD"]);
  } catch {
    // Nothing changed, or no repo/identity: the file is still saved.
    return null;
  }
}

export function writeMemoryFile(
  rel: string,
  content: string,
  message = `memory: edit ${rel}`,
): void {
  const full = safeResolve(rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  commitMemory(full, message);
}
