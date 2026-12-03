import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { runTask } from "./engine.ts";
import { loadProject } from "./memory/project.ts";
import type { Notifier } from "./notify/types.ts";
import { aosHome } from "./paths.ts";
import type { Runners } from "./runners/types.ts";
import type { TaskStore } from "./tasks/store.ts";
import { AGENTS } from "./tasks/types.ts";
import { removeWorktree } from "./workspace.ts";

export const EvalSpec = z.object({
  name: z.string().min(1),
  domain: z.string().min(1),
  project: z.string().min(1),
  agent: z.enum(AGENTS).default("claude"),
  goal: z.string().min(1),
  check: z.string().min(1),
  runs: z.number().int().positive().default(3),
  maxIterations: z.number().int().positive().default(1),
  budgetUsd: z.number().positive().optional(),
});
export type EvalSpec = z.infer<typeof EvalSpec>;

export const evalsDir = () => join(aosHome(), "evals");

export function loadEvals(filter?: string): EvalSpec[] {
  const dir = evalsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((f) => {
      const result = EvalSpec.safeParse(parse(readFileSync(join(dir, f), "utf8")));
      if (!result.success) throw new Error(`Invalid eval ${f}: ${z.prettifyError(result.error)}`);
      return result.data;
    })
    .filter((spec) => !filter || spec.name === filter);
}

export interface EvalReport {
  name: string;
  passes: number;
  runs: number;
  /** pass^k: every one of the k runs passed. */
  passAll: boolean;
  costUsd: number;
  seconds: number;
}

/**
 * Run each eval `runs` times, one task at a time, and record the result in the store.
 * Worktrees and branches are removed afterwards.
 */
export async function runEvals(
  store: TaskStore,
  runners: Runners,
  notify: Notifier,
  filter?: string,
): Promise<EvalReport[]> {
  const reports: EvalReport[] = [];
  for (const spec of loadEvals(filter)) {
    const { repo } = loadProject(spec.domain, spec.project);
    const report: EvalReport = {
      name: spec.name,
      passes: 0,
      runs: spec.runs,
      passAll: false,
      costUsd: 0,
      seconds: 0,
    };
    const started = new Date();
    for (let i = 0; i < spec.runs; i++) {
      const created = store.create({
        title: `eval: ${spec.name} #${i + 1}`,
        goal: spec.goal,
        domain: spec.domain,
        project: spec.project,
        agent: spec.agent,
        mode: spec.maxIterations > 1 ? "loop" : "single",
        checkCmd: spec.check,
        maxIterations: spec.maxIterations,
        budgetUsd: spec.budgetUsd,
      });
      const task = store.claim(created.id);
      if (!task)
        throw new Error(
          `Task ${created.id} was claimed by a worker; stop the worker while running evals`,
        );
      const done = await runTask(store, task, runners, notify);
      if (done.status === "done") report.passes++;
      report.costUsd += done.costUsd;
      if (done.worktree)
        removeWorktree(repo, done.worktree, { deleteBranch: done.branch ?? undefined });
    }
    report.seconds = Math.round((Date.now() - started.getTime()) / 1000);
    report.passAll = report.passes === report.runs;
    store.addEvalRun({
      name: spec.name,
      startedAt: started.toISOString(),
      runs: report.runs,
      passed: report.passes,
      costUsd: report.costUsd,
    });
    reports.push(report);
  }
  return reports;
}
