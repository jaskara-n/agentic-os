import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { git } from "./git.ts";
import { loadProject } from "./memory/project.ts";
import { paths } from "./paths.ts";
import type { Task } from "./tasks/types.ts";

/**
 * What a running Claude task is doing, read from Claude's own session logs on disk.
 * Reading costs no tokens: Claude writes these files anyway.
 */

/** API prices per million tokens: [input, output, cache read]. Cache writes: 1.25x input (5 min), 2x (1 hour). */
const PRICES: [RegExp, number, number, number][] = [
  [/fable|mythos/, 8, 40, 0.2],
  [/opus/, 4, 20, 0.2],
  [/sonnet/, 2, 10, 0.1],
  [/haiku/, 0.1, 0.5, 0.01],
];

export interface ToolCall {
  ts: string;
  name: string;
  /** The command, file or search it ran on, shortened. */
  detail: string;
  /** Set when a helper (subagent) made the call. */
  helper?: string;
}

export interface LiveUsage {
  tokensIn: number;
  tokensOut: number;
  /** Claude's own total once every run has ended, else estimated at API prices. */
  costUsd: number;
  /** True when costUsd is Claude's own total, not an estimate. */
  exact: boolean;
  /** The lead agent's model and effort level, and the models its helpers ran on. */
  model: string | null;
  effort: string | null;
  helperModels: string[];
  calls: ToolCall[];
}

interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
}

/** Claude keeps a project's sessions in a folder named after its path, non-letters as "-". */
function sessionDir(task: Task): string | null {
  if (task.agent !== "claude") return null;
  // A finished task's worktree is gone, but its logs stay under the same name.
  const worktree = task.worktree ?? join(paths.worktrees(), task.id);
  const dir = join(
    paths.account("claude", task.account ?? "main"),
    "projects",
    worktree.replace(/[^a-zA-Z0-9]/g, "-"),
  );
  return existsSync(dir) ? dir : null;
}

/** Session logs: each run's main log, plus its helpers' logs. */
function logFiles(dir: string): { file: string; helper?: string }[] {
  const out: { file: string; helper?: string }[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name.endsWith(".jsonl")) out.push({ file: path });
    const helpers = join(path, "subagents");
    if (statSync(path).isDirectory() && existsSync(helpers)) {
      for (const sub of readdirSync(helpers)) {
        if (!sub.endsWith(".jsonl")) continue;
        out.push({ file: join(helpers, sub), helper: helperName(join(helpers, sub)) });
      }
    }
  }
  return out;
}

function helperName(file: string): string {
  try {
    const meta = JSON.parse(readFileSync(file.replace(/\.jsonl$/, ".meta.json"), "utf8"));
    return String(meta.description ?? meta.agentType ?? "helper").slice(0, 60);
  } catch {
    return "helper";
  }
}

function price(model: string, u: Usage): number {
  const [, inp, out, read] = PRICES.find(([re]) => re.test(model)) ??
    PRICES[1] ?? [/./, 4, 20, 0.2];
  const write1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const write5m = (u.cache_creation_input_tokens ?? 0) - write1h;
  return (
    ((u.input_tokens ?? 0) * inp +
      (u.output_tokens ?? 0) * out +
      (u.cache_read_input_tokens ?? 0) * read +
      write5m * inp * 1.25 +
      write1h * inp * 2) /
    1e6
  );
}

const short = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The part of a tool call worth showing: the command, the file, the search. */
function detail(input: Record<string, unknown>, cwd: string | null): string {
  const value =
    input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query;
  const text = typeof value === "string" ? value : (input.description ?? input.prompt ?? "");
  return short(String(text).replaceAll(`${cwd}/`, "").replace(/\s+/g, " ").trim());
}

/** The task's most recent Claude session, to carry on with it after the worker restarts. */
export function lastSession(task: Task): string | null {
  const dir = sessionDir(task);
  if (!dir) return null;
  const latest = readdirSync(dir)
    .filter((name) => name.endsWith(".jsonl"))
    .map((name) => ({ name, time: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time)[0];
  return latest ? latest.name.replace(/\.jsonl$/, "") : null;
}

const cache = new Map<string, { key: string; usage: LiveUsage }>();

/** Live tokens, estimated cost and tool calls for a running Claude task; null when there's no log. */
export function liveUsage(task: Task): LiveUsage | null {
  const dir = sessionDir(task);
  if (!dir) return null;
  const files = logFiles(dir);
  const key = files.map(({ file }) => `${file}:${statSync(file).size}`).join("|");
  const hit = cache.get(task.id);
  if (hit?.key === key) return hit.usage;

  const seen = new Map<string, { model: string; usage: Usage }>();
  // Claude writes each run's exact total ("cost-state") when the run ends.
  const exact = new Map<string, number>();
  let runs = 0;
  let model: string | null = null;
  let effort: string | null = null;
  const helperModels = new Set<string>();
  const calls: ToolCall[] = [];
  for (const { file, helper } of files) {
    if (!helper) runs++;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!helper && line.includes('"cost-state"')) {
        try {
          const state = JSON.parse(line);
          if (typeof state.totalCostUSD === "number") exact.set(file, state.totalCostUSD);
        } catch {}
        continue;
      }
      if (!line.includes('"assistant"')) continue;
      let entry: {
        type?: string;
        timestamp?: string;
        effort?: string;
        message?: Record<string, unknown>;
      };
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      const m = entry.message;
      if (entry.type !== "assistant" || !m) continue;
      if (typeof m.model === "string" && m.model.startsWith("claude")) {
        if (helper) helperModels.add(m.model);
        else model = m.model;
      }
      if (!helper && typeof entry.effort === "string") effort = entry.effort;
      // A reply is logged once per content block; count its usage once.
      if (typeof m.id === "string" && m.usage) {
        seen.set(m.id, { model: String(m.model ?? ""), usage: m.usage as Usage });
      }
      for (const block of (m.content as Record<string, unknown>[] | undefined) ?? []) {
        if (block.type !== "tool_use") continue;
        calls.push({
          ts: entry.timestamp ?? "",
          name: String(block.name),
          detail: detail((block.input ?? {}) as Record<string, unknown>, task.worktree),
          ...(helper ? { helper } : {}),
        });
      }
    }
  }
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  for (const { model, usage: u } of seen.values()) {
    tokensIn +=
      (u.input_tokens ?? 0) +
      (u.cache_read_input_tokens ?? 0) +
      (u.cache_creation_input_tokens ?? 0);
    tokensOut += u.output_tokens ?? 0;
    costUsd += price(model, u);
  }
  calls.sort((a, b) => a.ts.localeCompare(b.ts));
  const done = runs > 0 && exact.size === runs;
  const usage = {
    tokensIn,
    tokensOut,
    costUsd: done ? [...exact.values()].reduce((a, b) => a + b, 0) : costUsd,
    exact: done,
    model,
    effort,
    helperModels: [...helperModels],
    calls,
  };
  cache.set(task.id, { key, usage });
  return usage;
}

export interface Step {
  n: number;
  title: string;
  state: "done" | "doing" | "todo";
}

export interface Progress {
  steps: Step[];
  /** The task's commits so far, oldest first. */
  commits: string[];
}

/**
 * Commits on a task's branch since it started, read from the project repo so they survive the
 * working copy being deleted and the branch being merged (Accept merges with --no-ff).
 */
function taskCommits(task: Task): string[] {
  try {
    const branch = task.branch ?? `agent/${task.id}`;
    const repo = loadProject(task.domain, task.project).repo;
    const tip = git(repo, ["rev-parse", branch]);
    let base = git(repo, ["merge-base", "HEAD", branch]);
    if (base === tip) {
      // Merged: start from the first parent of the merge that brought the branch in.
      const merge = git(repo, ["rev-list", "--first-parent", "--merges", "--parents", "HEAD"])
        .split("\n")
        .map((line) => line.split(" "))
        .find((parents) => parents.slice(2).includes(tip));
      if (!merge?.[1]) return [];
      base = merge[1];
    }
    return git(repo, ["log", "--reverse", "--no-merges", "--format=%s", `${base}..${branch}`])
      .split("\n")
      .filter(Boolean);
  } catch {
    return [];
  }
}

const WORDS = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3),
  );

/**
 * Where a multi-step task is: its "## Step N: title" sections, each marked done when a commit
 * says "Step N" or clearly matches its title. Null for a task without steps.
 */
export function stepProgress(task: Task): Progress | null {
  const steps = [...task.goal.matchAll(/^## Step (\d+): (.+)$/gm)].map((m) => ({
    n: Number(m[1]),
    title: (m[2] ?? "").trim(),
  }));
  if (steps.length < 2) return null;
  const commits = taskCommits(task);
  const done = new Set<number>();
  for (const subject of commits) {
    const tagged = /^step (\d+)\b/i.exec(subject);
    if (tagged) {
      done.add(Number(tagged[1]));
      continue;
    }
    const words = WORDS(subject);
    // The step sharing the most words (at least 2) with the commit message.
    let best = { n: 0, shared: 1 };
    for (const s of steps) {
      const shared = [...WORDS(s.title)].filter((w) => words.has(w)).length;
      if (shared > best.shared) best = { n: s.n, shared };
    }
    if (best.n) done.add(best.n);
  }
  let doing = false;
  return {
    commits,
    steps: steps.map((s) => {
      if (done.has(s.n)) return { ...s, state: "done" };
      if (!doing && ["running", "checking"].includes(task.status)) {
        doing = true;
        return { ...s, state: "doing" };
      }
      return { ...s, state: "todo" };
    }),
  };
}
