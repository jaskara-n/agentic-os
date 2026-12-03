import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { paths } from "../paths.ts";
import type { EvalRunInfo, WorkerInfo } from "../system.ts";
import type { EventType, NewTask, Status, Task, TaskEvent } from "./types.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  goal TEXT NOT NULL,
  domain TEXT NOT NULL,
  project TEXT NOT NULL,
  agent TEXT NOT NULL,
  mode TEXT NOT NULL,
  plan_gate INTEGER NOT NULL DEFAULT 0,
  check_cmd TEXT,
  max_iterations INTEGER NOT NULL DEFAULT 1,
  budget_usd REAL,
  status TEXT NOT NULL,
  plan TEXT,
  iterations INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  branch TEXT,
  worktree TEXT,
  stop_requested INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks(status);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  ts TEXT NOT NULL,
  type TEXT NOT NULL,
  message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_task ON events(task_id, id);
CREATE TABLE IF NOT EXISTS workers (
  id TEXT PRIMARY KEY,
  host TEXT NOT NULL,
  started_at TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  running INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS eval_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  started_at TEXT NOT NULL,
  runs INTEGER NOT NULL,
  passed INTEGER NOT NULL,
  cost_usd REAL NOT NULL
);
`;

/** A worker is online if it heartbeat within this window. */
const WORKER_ONLINE_MS = 30_000;

type Row = Record<string, string | number | null>;

const COLUMNS: Record<keyof Task, string> = {
  id: "id",
  title: "title",
  goal: "goal",
  domain: "domain",
  project: "project",
  agent: "agent",
  mode: "mode",
  planGate: "plan_gate",
  checkCmd: "check_cmd",
  maxIterations: "max_iterations",
  budgetUsd: "budget_usd",
  status: "status",
  plan: "plan",
  iterations: "iterations",
  costUsd: "cost_usd",
  tokensIn: "tokens_in",
  tokensOut: "tokens_out",
  branch: "branch",
  worktree: "worktree",
  stopRequested: "stop_requested",
  error: "error",
  createdAt: "created_at",
  updatedAt: "updated_at",
};
const BOOLEAN_FIELDS = new Set<keyof Task>(["planGate", "stopRequested"]);

function toTask(row: Row): Task {
  const task: Record<string, unknown> = {};
  for (const [key, col] of Object.entries(COLUMNS)) {
    const value = row[col];
    task[key] = BOOLEAN_FIELDS.has(key as keyof Task) ? value === 1 : value;
  }
  return task as unknown as Task;
}

/** SQLite-backed task store. One file, shared by the CLI, worker and dashboard. */
export class TaskStore {
  readonly db: DatabaseSync;

  constructor(file: string = paths.db()) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(
      "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
    );
    this.db.exec(SCHEMA);
  }

  create(input: NewTask): Task {
    const now = new Date().toISOString();
    const task: Task = {
      id: randomUUID().slice(0, 8),
      title: input.title,
      goal: input.goal,
      domain: input.domain,
      project: input.project,
      agent: input.agent,
      mode: input.mode,
      planGate: input.planGate ?? false,
      checkCmd: input.checkCmd ?? null,
      maxIterations: input.mode === "loop" ? (input.maxIterations ?? 5) : 1,
      budgetUsd: input.budgetUsd ?? null,
      status: "queued",
      plan: null,
      iterations: 0,
      costUsd: 0,
      tokensIn: 0,
      tokensOut: 0,
      branch: null,
      worktree: null,
      stopRequested: false,
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    const cols = Object.values(COLUMNS);
    const values = (Object.keys(COLUMNS) as (keyof Task)[]).map((k) => {
      const v = task[k];
      return typeof v === "boolean" ? Number(v) : v;
    });
    this.db
      .prepare(`INSERT INTO tasks (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`)
      .run(...values);
    this.event(task.id, "status", "queued");
    return task;
  }

  get(id: string): Task | undefined {
    const row = this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as Row | undefined;
    return row ? toTask(row) : undefined;
  }

  list(filter: { status?: Status } = {}): Task[] {
    const rows = filter.status
      ? this.db
          .prepare("SELECT * FROM tasks WHERE status = ? ORDER BY created_at DESC")
          .all(filter.status)
      : this.db.prepare("SELECT * FROM tasks ORDER BY created_at DESC").all();
    return (rows as Row[]).map(toTask);
  }

  update(id: string, patch: Partial<Omit<Task, "id" | "createdAt">>): Task {
    const entries = Object.entries(patch) as [keyof Task, unknown][];
    if (entries.length > 0) {
      const sets = entries.map(([k]) => `${COLUMNS[k]} = ?`);
      const values = entries.map(([, v]) => (typeof v === "boolean" ? Number(v) : v)) as (
        | string
        | number
        | null
      )[];
      this.db
        .prepare(`UPDATE tasks SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`)
        .run(...values, new Date().toISOString(), id);
    }
    if (patch.status) this.event(id, "status", patch.status);
    const task = this.get(id);
    if (!task) throw new Error(`Task ${id} not found`);
    return task;
  }

  /** Atomically claim the oldest queued task for a worker. */
  claimNext(): Task | undefined {
    const row = this.db
      .prepare(
        `UPDATE tasks SET status = 'running', updated_at = ?
         WHERE id = (SELECT id FROM tasks WHERE status = 'queued' ORDER BY created_at LIMIT 1)
         RETURNING *`,
      )
      .get(new Date().toISOString()) as Row | undefined;
    if (!row) return undefined;
    const task = toTask(row);
    this.event(task.id, "status", "running");
    return task;
  }

  /** Atomically claim one specific queued task (e.g. to run it now, outside the worker). */
  claim(id: string): Task | undefined {
    const row = this.db
      .prepare(
        "UPDATE tasks SET status = 'running', updated_at = ? WHERE id = ? AND status = 'queued' RETURNING *",
      )
      .get(new Date().toISOString(), id) as Row | undefined;
    if (!row) return undefined;
    this.event(id, "status", "running");
    return toTask(row);
  }

  approvePlan(id: string): Task {
    return this.update(id, { status: "queued" });
  }

  requestStop(id: string): Task {
    const task = this.get(id);
    if (!task) throw new Error(`Task ${id} not found`);
    // Tasks no worker is holding can be cancelled immediately.
    if (task.status === "queued" || task.status === "awaiting_approval") {
      return this.update(id, { status: "cancelled", stopRequested: true });
    }
    return this.update(id, { stopRequested: true });
  }

  event(taskId: string, type: EventType, message: string): void {
    this.db
      .prepare("INSERT INTO events (task_id, ts, type, message) VALUES (?, ?, ?, ?)")
      .run(taskId, new Date().toISOString(), type, message);
  }

  events(taskId: string, afterId = 0): TaskEvent[] {
    return (
      this.db
        .prepare("SELECT * FROM events WHERE task_id = ? AND id > ? ORDER BY id")
        .all(taskId, afterId) as Row[]
    ).map((r) => ({
      id: Number(r.id),
      taskId: String(r.task_id),
      ts: String(r.ts),
      type: r.type as EventType,
      message: String(r.message),
    }));
  }

  /** Record that worker `id` is alive and running `running` tasks. */
  heartbeat(id: string, host: string, running: number): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO workers (id, host, started_at, last_seen, running) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen, running = excluded.running`,
      )
      .run(id, host, now, now, running);
  }

  listWorkers(): WorkerInfo[] {
    const since = Date.now() - WORKER_ONLINE_MS;
    return (this.db.prepare("SELECT * FROM workers ORDER BY started_at").all() as Row[]).map(
      (r) => ({
        id: String(r.id),
        host: String(r.host),
        startedAt: String(r.started_at),
        lastSeen: String(r.last_seen),
        running: Number(r.running),
        online: Date.parse(String(r.last_seen)) >= since,
      }),
    );
  }

  removeWorker(id: string): void {
    this.db.prepare("DELETE FROM workers WHERE id = ?").run(id);
  }

  addEvalRun(run: Omit<EvalRunInfo, "allPassed">): void {
    this.db
      .prepare(
        "INSERT INTO eval_runs (name, started_at, runs, passed, cost_usd) VALUES (?, ?, ?, ?, ?)",
      )
      .run(run.name, run.startedAt, run.runs, run.passed, run.costUsd);
  }

  /** Eval runs, newest first. */
  evalRuns(limit = 100): EvalRunInfo[] {
    return (
      this.db
        .prepare("SELECT * FROM eval_runs ORDER BY started_at DESC, id DESC LIMIT ?")
        .all(limit) as Row[]
    ).map((r) => ({
      name: String(r.name),
      startedAt: String(r.started_at),
      runs: Number(r.runs),
      passed: Number(r.passed),
      allPassed: r.passed === r.runs,
      costUsd: Number(r.cost_usd),
    }));
  }

  close(): void {
    this.db.close();
  }
}
