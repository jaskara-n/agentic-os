import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { git } from "../git.ts";
import { aosHome, paths } from "../paths.ts";
import { capFor, countLines } from "./caps.ts";
import { commitMemory } from "./files.ts";
import { HIDDEN } from "./lint.ts";
import { type MemoryPolicy, SOURCES, type Source } from "./policy.ts";

/** Files in the task's scratch folder: the agent's suggestions, and the guide it follows. */
export const PROPOSALS_FILE = "memory.md";
export const GUIDE_FILE = "memory-guide.md";

export const KINDS = ["how-to", "gotcha", "convention", "decision", "preference", "fact"] as const;
export type Kind = (typeof KINDS)[number];

/** Where a suggestion may go, by level. Core rules are never a target. */
const TARGETS: [RegExp, string][] = [
  [/^project\/(index|boot)\.md$/, "project"],
  [/^project\/(wiki|decisions|notes)\/[\w.-]+\.md$/, "project"],
  [/^area\/domain\.md$/, "area"],
  [/^area\/shared\/[\w.-]+\.md$/, "area"],
  [/^you\/you\.md$/, "you"],
];

export interface ProposalDraft {
  /** Level-prefixed target, e.g. "project/wiki/auth.md", "area/shared/style.md", "you/you.md". */
  target: string;
  kind: Kind;
  source: Source;
  reason: string;
  content: string;
  /** Replace the whole file instead of appending (a rewritten product spec). */
  replace?: boolean;
}

export type ProposalStatus = "pending" | "approved" | "rejected" | "auto" | "undone";

export interface MemoryProposal extends ProposalDraft {
  id: number;
  taskId: string;
  domain: string;
  project: string;
  status: ProposalStatus;
  /** Why it needs you (empty when it was auto-saved). */
  reviewReasons: string[];
  /** Memory-repo commit that saved it, for undo. */
  commit: string | null;
  createdAt: string;
}

export function levelOf(target: string): string | undefined {
  return TARGETS.find(([re]) => re.test(target))?.[1];
}

/** Bare project paths ("wiki/x.md") are accepted as "project/wiki/x.md". */
function normalizeTarget(raw: string): string {
  const t = raw.trim().replace(/^`|`$/g, "");
  return /^(project|area|you)\//.test(t) ? t : `project/${t}`;
}

/**
 * Parse `.task/memory.md`: blocks of `## <target>`, optional `Kind:`, `Source:` and `Why:` lines,
 * then the text to add. Unknown targets are dropped; unknown sources count as external.
 */
export function parseProposals(text: string): ProposalDraft[] {
  return text
    .split(/^## /m)
    .slice(1)
    .map((block) => {
      const [head = "", ...rest] = block.split("\n");
      const meta: Record<string, string> = {};
      const body = rest.filter((line) => {
        const m = /^(kind|source|why|replace):\s*(.*)$/i.exec(line.trim());
        if (!m?.[1] || m[1].toLowerCase() in meta) return true;
        meta[m[1].toLowerCase()] = (m[2] ?? "").trim();
        return false;
      });
      const kind = (meta.kind ?? "").toLowerCase();
      const source = (meta.source ?? "").toLowerCase();
      return {
        target: normalizeTarget(head),
        kind: (KINDS as readonly string[]).includes(kind) ? (kind as Kind) : "fact",
        source: (SOURCES as readonly string[]).includes(source) ? (source as Source) : "external",
        reason: meta.why ?? "",
        content: body.join("\n").trim(),
        // Only a wiki page may be rewritten whole; elsewhere text is always added.
        ...(/^(yes|true)$/i.test(meta.replace ?? "") &&
        /^project\/wiki\//.test(normalizeTarget(head))
          ? { replace: true }
          : {}),
      };
    })
    .filter((p) => levelOf(p.target) && p.content.length > 0);
}

export function readProposals(worktree: string, taskDir: string): ProposalDraft[] {
  const file = join(worktree, taskDir, PROPOSALS_FILE);
  return existsSync(file) ? parseProposals(readFileSync(file, "utf8")) : [];
}

/** Absolute memory file a target points at, for one task's area and project. */
export function targetFile(domain: string, project: string, target: string): string {
  if (!levelOf(target)) throw new Error(`Not a memory target: ${target}`);
  const [level, ...rest] = target.split("/");
  const base =
    level === "you"
      ? paths.core()
      : level === "area"
        ? paths.domain(domain)
        : paths.project(domain, project);
  return join(base, ...rest);
}

const glob = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);

const LEVEL_LABEL: Record<string, string> = {
  you: "Goes to your personal profile (you.md)",
  area: "Goes to the whole area, not just this project",
};

/**
 * Why a suggestion needs you, by fixed rules (never the agent's own judgement). Empty = it may be
 * auto-saved.
 */
export function reviewReasons(
  draft: ProposalDraft,
  policy: MemoryPolicy,
  domain: string,
  project: string,
): string[] {
  const reasons: string[] = [];
  if (!policy.autoSave) reasons.push("Auto-save is off here");
  if (!policy.autoSaveTo.some((p) => glob(p).test(draft.target))) {
    const level = levelOf(draft.target) ?? "";
    reasons.push(LEVEL_LABEL[level] ?? `${draft.target} isn't on the auto-save list`);
  }
  if (!policy.autoSaveSources.includes(draft.source)) {
    reasons.push("Comes from an outside source (web, docs or issues)");
  }
  if (draft.replace) reasons.push("Rewrites the whole page");
  const lines = countLines(draft.content);
  if (lines > policy.maxLines) reasons.push(`Longer than ${policy.maxLines} lines`);
  const lower = draft.content.toLowerCase();
  const words = policy.alwaysReviewWords.filter((w) =>
    new RegExp(`\\b${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lower),
  );
  if (words.length > 0) reasons.push(`Mentions ${words.map((w) => `"${w}"`).join(", ")}`);
  if (HIDDEN.test(draft.content)) reasons.push("Contains hidden characters");
  const file = targetFile(domain, project, draft.target);
  const cap = capFor(relative(aosHome(), file));
  const current = !draft.replace && existsSync(file) ? countLines(readFileSync(file, "utf8")) : 0;
  if (cap !== null && current + lines + 1 > cap)
    reasons.push(`Would make the file longer than its ${cap}-line limit`);
  return reasons;
}

/**
 * Append the text to the target memory file (or replace it, for a rewrite) and commit it in its
 * memory repo.
 * Returns the commit, or null if it could not be committed (the file is still saved).
 */
export function applyProposal(
  p: Pick<MemoryProposal, "domain" | "project" | "target" | "taskId" | "replace">,
  content: string,
): string | null {
  const file = targetFile(p.domain, p.project, p.target);
  mkdirSync(dirname(file), { recursive: true });
  if (p.replace) {
    writeFileSync(file, `${content.trim()}\n`);
    return commitMemory(file, `memory: rewrite ${p.target} (task ${p.taskId}, ${p.project})`);
  }
  const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
  const sep =
    existing === "" || existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  appendFileSync(file, `${sep}${content.trim()}\n`);
  return commitMemory(file, `memory: ${p.target} (task ${p.taskId}, ${p.project})`);
}

/** Undo a saved suggestion by reverting its commit. Fails if the file was edited since. */
export function undoProposal(
  p: Pick<MemoryProposal, "domain" | "project" | "target" | "commit">,
): void {
  if (!p.commit) throw new Error("This one has no commit to undo; edit the file instead");
  const cwd = dirname(targetFile(p.domain, p.project, p.target));
  try {
    git(cwd, ["revert", "--no-edit", p.commit]);
  } catch {
    try {
      git(cwd, ["revert", "--abort"]);
    } catch {}
    throw new Error("The file changed since; open it on the Memory page and remove the text there");
  }
}

/** The guide agents follow when suggesting memory: yours (core, area, project), then the format. */
export function memoryGuide(domain: string, project: string): string {
  const parts = [
    join(paths.core(), GUIDE_FILE),
    join(paths.domain(domain), GUIDE_FILE),
    join(paths.project(domain, project), GUIDE_FILE),
  ]
    .filter(existsSync)
    .map((f) => readFileSync(f, "utf8").trim());
  parts.push(`## Format (fixed)

Write suggestions to .task/${PROPOSALS_FILE}, one block each:

    ## <target>
    Kind: ${KINDS.join(" | ")}
    Source: observed | you | external
    Why: <one line>
    Replace: yes   (optional, wiki pages only: your text replaces the whole page)
    <the text to add>

Targets: project/boot.md, project/index.md, project/wiki/<topic>.md, project/decisions/<name>.md,
area/shared/<topic>.md, area/domain.md, you/you.md. Text is appended to the end of the file.
Source: observed = you saw it happen in this task; you = the person said it; external = you read it
(web, docs, issues, comments). Be honest: external suggestions are checked by the person.
Never edit memory files directly.`);
  return `${parts.join("\n\n")}\n`;
}

export const GUIDE_MD = `# Memory guide

What agents should suggest remembering, and where. Edit freely: your rules here steer every agent.
Add a memory-guide.md to an area or project folder for extra rules there.

## Worth saving
- How to run, test or debug something that took effort to find out
- Gotchas: what broke and why
- Conventions the code follows that one file doesn't show
- Decisions and their reason, only if someone stated or confirmed them
- Preferences the person said during the task

## Never save
- Secrets, keys, tokens, personal data
- What is obvious from reading the code
- Details that only matter for this task (those go in progress notes)
- Guesses. If unsure, don't suggest it

## Where it goes
- project/boot.md: install, run, test
- project/wiki/<topic>.md: how one part works, gotchas
- project/index.md: only to fix the summary or map
- project/decisions/<name>.md: a decision and why
- area/shared/<topic>.md: true for every project in this area
- you/you.md: how the person likes to work
`;
