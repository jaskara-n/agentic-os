import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aosHome } from "../paths.ts";
import { ALWAYS_LOADED_MAX, capFor, countLines } from "./caps.ts";
import { listMemoryFiles } from "./files.ts";

export interface LintIssue {
  path: string;
  message: string;
}

/** Invisible or direction-changing characters that can hide instructions from a human reviewer. */
export const HIDDEN = /[­᠎​-‏‪-‮⁠-⁤⁦-⁩﻿\u{E0000}-\u{E007F}]/u;

export function lintText(path: string, text: string): LintIssue[] {
  const issues: LintIssue[] = [];
  const max = capFor(path);
  const lines = countLines(text);
  if (max !== null && lines > max) issues.push({ path, message: `${lines} lines (max ${max})` });
  text.split("\n").forEach((line, i) => {
    const match = HIDDEN.exec(line);
    if (match) {
      const code = match[0].codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0");
      issues.push({ path, message: `line ${i + 1}: hidden Unicode character U+${code}` });
    }
  });
  return issues;
}

/** Check every memory file against its line cap and for hidden Unicode, plus the always-loaded total per project. */
export function lintMemory(): LintIssue[] {
  const home = aosHome();
  const lines = new Map<string, number>();
  const issues: LintIssue[] = [];
  for (const { path } of listMemoryFiles()) {
    const text = readFileSync(join(home, path), "utf8");
    lines.set(path, countLines(text));
    issues.push(...lintText(path, text));
  }
  const base = (lines.get("core/core.md") ?? 0) + (lines.get("core/you.md") ?? 0);
  for (const path of lines.keys()) {
    const m = /^domains\/([^/]+)\/projects\/[^/]+\/index\.md$/.exec(path);
    if (!m) continue;
    const total = base + (lines.get(`domains/${m[1]}/domain.md`) ?? 0) + (lines.get(path) ?? 0);
    if (total > ALWAYS_LOADED_MAX) {
      issues.push({
        path,
        message: `always-loaded total ${total} lines (max ${ALWAYS_LOADED_MAX})`,
      });
    }
  }
  return issues;
}
