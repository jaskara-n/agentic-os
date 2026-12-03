import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { aosHome } from "../paths.ts";

/** Folders under AOS_HOME that hold editable memory (everything else is state). */
const MEMORY_ROOTS = ["core", "domains"];

export interface MemoryFile {
  /** Path relative to AOS_HOME, e.g. "domains/work/projects/api/index.md". */
  path: string;
  lines: number;
}

function safeResolve(rel: string): string {
  const root = resolve(aosHome());
  const full = resolve(root, rel);
  const top = relative(root, full).split(sep)[0];
  if (!full.startsWith(root + sep) || !top || !MEMORY_ROOTS.includes(top)) {
    throw new Error(`Path outside memory: ${rel}`);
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

export function writeMemoryFile(rel: string, content: string): void {
  const full = safeResolve(rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}
