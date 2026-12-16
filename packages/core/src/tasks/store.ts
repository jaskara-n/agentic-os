import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isConversation } from "../conversation.ts";
import type { MemoryProposal, ProposalDraft, ProposalStatus } from "../memory/proposals.ts";
import { paths } from "../paths.ts";
import { doneWhen } from "../plan.ts";
import type { EvalRunInfo, WorkerInfo } from "../system.ts";
import type {
  EventType,
  Message,
  MessageRole,
  Model,
  NewTask,
  QueueHow,
  Review,
  Status,
  SuggestedTask,
  Task,
  TaskEvent,
  Wrap,
} from "./types.ts";
import { MODELS } from "./types.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  goal TEXT NOT NULL,
  domain TEXT NOT NULL,
  project TEXT NOT NULL,
  agent TEXT NOT NULL,
  mode TEXT NOT NULL,
  kind TEXT,
  plan_gate INTEGER NOT NULL DEFAULT 0,
  check_cmd TEXT,
  max_iterations INTEGER NOT NULL DEFAULT 1,
  budget_usd REAL,
  account TEXT,
  browser TEXT,
  status TEXT NOT NULL,
  plan TEXT,
  answers TEXT,
  iterations INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  branch TEXT,
  worktree TEXT,
  stop_requested INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  proof TEXT,
  review TEXT,
  review_note TEXT,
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
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  tasks TEXT,
  ts TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_task ON messages(task_id, id);
CREATE TABLE IF NOT EXISTS workers (
  id TEXT PRIMARY KEY,
  host TEXT NOT NULL,
  started_at TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  running INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS memory_proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  project TEXT NOT NULL,
  target TEXT NOT NULL,
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  reason TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL,
  review_reasons TEXT NOT NULL DEFAULT '[]',
  replace_file INTEGER NOT NULL DEFAULT 0,
  commit_sha TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS memory_proposals_status ON memory_proposals(status, id);
CREATE TABLE IF NOT EXISTS eval_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  started_at TEXT NOT NULL,
  runs INTEGER NOT NULL,
  passed INTEGER NOT NULL,
  cost_usd REAL NOT NULL
);
`;

/** The memory suggestion a reject note becomes: a preference for every task in the project. */
export function rejectLesson(taskId: string, note: string): ProposalDraft {
  const text = note.trim().replace(/\s+/g, " ");
  return {
    target: "project/index.md",
    kind: "preference",
    source: "you",
    reason: `You rejected task ${taskId} with this note`,
    content: `- ${text}`,
  };
}

const FINISHED_STATUSES = new Set<Status>(["done", "failed", "cancelled"]);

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
  kind: "kind",
  planGate: "plan_gate",
  checkCmd: "check_cmd",
  maxIterations: "max_iterations",
  budgetUsd: "budget_usd",
  account: "account",
  browser: "browser",
  status: "status",
  plan: "plan",
  answers: "answers",
  wrap: "wrap",
  after: "after_ids",
  model: "model",
  nudge: "nudge",
  followUp: "follow_up",
  iterations: "iterations",
  costUsd: "cost_usd",
  tokensIn: "tokens_in",
  tokensOut: "tokens_out",
  branch: "branch",
  worktree: "worktree",
  stopRequested: "stop_requested",
  error: "error",
  proof: "proof",
  review: "review",
  reviewNote: "review_note",
  createdAt: "created_at",
  updatedAt: "updated_at",
};
const BOOLEAN_FIELDS = new Set<keyof Task>(["planGate", "stopRequested", "followUp"]);

/** Statuses where a task is using its project's code (a worktree and an agent). */
const BUSY = ["planning", "running", "checking"];

/** A value as SQLite stores it: booleans as 0/1, lists as JSON. */
function toCell(v: unknown): string | number | null {
  if (typeof v === "boolean") return Number(v);
  if (Array.isArray(v)) return JSON.stringify(v);
  return v as string | number | null;
}

function toTask(row: Row): Task {
  const task: Record<string, unknown> = {};
  for (const [key, col] of Object.entries(COLUMNS)) {
    const value = row[col];
    task[key] = BOOLEAN_FIELDS.has(key as keyof Task) ? value === 1 : value;
  }
  task.kind ??= "build";
  task.after = typeof row.after_ids === "string" ? JSON.parse(row.after_ids) : [];
  return task as unknown as Task;
}

/** Several planned tasks as one goal: steps in order, and every step's checks in one list. */
export function combineSteps(steps: SuggestedTask[]): string {
  const checks: string[] = [];
  const body = steps.map((step, n) => {
    const text = step.goal.split(/^##\s*Done when/im)[0] ?? "";
    for (const item of doneWhen(step.goal)) checks.push(`- Step ${n + 1}: ${item}`);
    return `## Step ${n + 1}: ${step.title}\n\n${text.trim()}`;
  });
  return [
    'Do these steps in order, in this one session. Commit after each step, starting the message with its number ("Step 2: ..."). Use helpers (subagents) for side jobs like reading docs, when it saves time.',
    ...body,
    `## Done when\n\n${checks.join("\n")}`,
  ].join("\n\n");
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
    // Columns added after the first release: add them to existing databases.
    const columns = (this.db.prepare("PRAGMA table_info(tasks)").all() as Row[]).map((c) => c.name);
    for (const col of [
      "account",
      "browser",
      "proof",
      "review",
      "review_note",
      "kind",
      "answers",
      "wrap",
      "after_ids",
      "model",
      "nudge",
    ]) {
      if (!columns.includes(col)) this.db.exec(`ALTER TABLE tasks ADD COLUMN ${col} TEXT`);
    }
    if (!columns.includes("follow_up")) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN follow_up INTEGER NOT NULL DEFAULT 0");
    }
    const proposalColumns = (
      this.db.prepare("PRAGMA table_info(memory_proposals)").all() as Row[]
    ).map((c) => c.name);
    if (!proposalColumns.includes("replace_file")) {
      this.db.exec(
        "ALTER TABLE memory_proposals ADD COLUMN replace_file INTEGER NOT NULL DEFAULT 0",
      );
    }
    this.migrateInterviews();
  }

  /**
   * One-round interviews from before conversations kept their questions in `plan` and your
   * answers in `answers`: turn those into the first messages, so they continue as conversations.
   */
  private migrateInterviews(): void {
    const old = this.db
      .prepare(
        "SELECT * FROM tasks WHERE kind IN ('interview', 'design') AND plan IS NOT NULL AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.task_id = tasks.id)",
      )
      .all() as Row[];
    for (const row of old) {
      const task = toTask(row);
      this.addMessage(task.id, "agent", task.plan ?? "");
      if (task.answers) this.addMessage(task.id, "you", task.answers);
      this.update(task.id, { plan: null, answers: null });
    }
  }

  create(input: NewTask): Task {
    const now = new Date().toISOString();
    const asks = isConversation(input.kind ?? "build");
    const task: Task = {
      id: randomUUID().slice(0, 8),
      title: input.title,
      goal: input.goal,
      domain: input.domain,
      project: input.project,
      agent: input.agent,
      mode: input.mode,
      kind: input.kind ?? "build",
      // A conversation always stops for you after each round.
      planGate: asks ? true : (input.planGate ?? false),
      checkCmd: input.checkCmd ?? null,
      maxIterations: input.mode === "loop" && !asks ? (input.maxIterations ?? 5) : 1,
      budgetUsd: input.budgetUsd ?? null,
      account: input.account ?? null,
      browser: input.browser ?? null,
      status: "queued",
      plan: null,
      answers: null,
      wrap: null,
      after: [...new Set(input.after ?? [])],
      model: input.model ?? null,
      nudge: null,
      followUp: false,
      iterations: 0,
      costUsd: 0,
      tokensIn: 0,
      tokensOut: 0,
      branch: null,
      worktree: null,
      stopRequested: false,
      error: null,
      proof: null,
      review: null,
      reviewNote: null,
      createdAt: now,
      updatedAt: now,
    };
    const cols = Object.values(COLUMNS);
    const values = (Object.keys(COLUMNS) as (keyof Task)[]).map((k) => toCell(task[k]));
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
      const values = entries.map(([, v]) => toCell(v));
      this.db
        .prepare(`UPDATE tasks SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`)
        .run(...values, new Date().toISOString(), id);
    }
    if (patch.status) this.event(id, "status", patch.status);
    const task = this.get(id);
    if (!task) throw new Error(`Task ${id} not found`);
    return task;
  }

  /**
   * Atomically claim the oldest queued task that may start: everything it waits for is accepted,
   * and its project is under its limit of build tasks at once (`limit`, default no limit).
   * Conversations never change code, so they skip both rules.
   */
  claimNext(limit: (task: Task) => number = () => Number.POSITIVE_INFINITY): Task | undefined {
    const queued = (
      this.db
        .prepare("SELECT * FROM tasks WHERE status = 'queued' ORDER BY created_at")
        .all() as Row[]
    ).map(toTask);
    const busy = new Map<string, number>();
    for (const r of this.db
      .prepare(
        `SELECT domain, project, COUNT(*) AS n FROM tasks
         WHERE status IN (${BUSY.map(() => "?").join(",")}) AND COALESCE(kind, 'build') = 'build'
         GROUP BY domain, project`,
      )
      .all(...BUSY) as Row[]) {
      busy.set(`${r.domain}/${r.project}`, Number(r.n));
    }
    for (const task of queued) {
      // A question about finished work doesn't wait in line behind new work.
      if (task.kind === "build" && !task.followUp) {
        if (this.waitingOn(task).length > 0) continue;
        if ((busy.get(`${task.domain}/${task.project}`) ?? 0) >= limit(task)) continue;
      }
      const row = this.db
        .prepare(
          "UPDATE tasks SET status = 'running', updated_at = ? WHERE id = ? AND status = 'queued' RETURNING *",
        )
        .get(new Date().toISOString(), task.id) as Row | undefined;
      if (!row) continue; // another worker took it
      this.event(task.id, "status", "running");
      return toTask(row);
    }
    return undefined;
  }

  /** The tasks this one still waits for: any of its `after` not yet accepted. */
  waitingOn(task: Task): Task[] {
    return task.after
      .map((id) => this.get(id))
      .filter(
        (t): t is Task => t !== undefined && !(t.status === "done" && t.review === "accepted"),
      );
  }

  /** Start without waiting for the tasks it was ordered after. */
  stopWaiting(id: string): Task {
    const task = this.get(id);
    if (!task) throw new Error(`Task ${id} not found`);
    if (task.after.length === 0) return task;
    this.event(id, "log", "No longer waits for other tasks.");
    return this.update(id, { after: [] });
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

  /** Queue a planned task. Refused when the plan has no "Done when" checklist to judge it by. */
  /** Approve a plan, or in a conversation send your reply. Either way it goes back to the queue. */
  approvePlan(id: string, answers?: string): Task {
    const task = this.get(id);
    if (!task) throw new Error(`Task ${id} not found`);
    if (isConversation(task.kind)) return this.say(id, answers ?? "");
    if (task.status !== "awaiting_approval") throw new Error(`${id} is not awaiting approval`);
    if (doneWhen(task.plan).length === 0) {
      throw new Error(`${id}'s plan has no "Done when" checklist; reject it and try again`);
    }
    return this.update(id, { status: "queued" });
  }

  /** A conversation that is waiting for you, or a clear error. */
  private yourTurn(id: string): Task {
    const task = this.get(id);
    if (!task) throw new Error(`Task ${id} not found`);
    if (!isConversation(task.kind)) throw new Error(`${id} is not a conversation`);
    if (task.status !== "awaiting_approval") {
      throw new Error(
        FINISHED_STATUSES.has(task.status)
          ? `${id} has ended`
          : `${id} is busy: wait for its reply`,
      );
    }
    return task;
  }

  /** Your reply in a conversation: the agent answers next. */
  say(id: string, text: string): Task {
    this.yourTurn(id);
    const message = text.trim();
    if (!message) throw new Error("Write something first");
    this.addMessage(id, "you", message);
    return this.update(id, { status: "queued", wrap: null, error: null });
  }

  /**
   * Ask a conversation to write something now: a memory file for you to approve, or a list of
   * build tasks. What you type alongside goes in as your last message.
   */
  requestWrap(id: string, wrap: Wrap, note = ""): Task {
    this.yourTurn(id);
    if (note.trim()) this.addMessage(id, "you", note.trim());
    return this.update(id, { status: "queued", wrap, error: null });
  }

  /** End a conversation: it counts as done. */
  endConversation(id: string): Task {
    this.yourTurn(id);
    return this.update(id, { status: "done", wrap: null });
  }

  addMessage(
    taskId: string,
    role: MessageRole,
    text: string,
    tasks: SuggestedTask[] | null = null,
  ): Message {
    const ts = new Date().toISOString();
    const result = this.db
      .prepare("INSERT INTO messages (task_id, role, text, tasks, ts) VALUES (?, ?, ?, ?, ?)")
      .run(taskId, role, text, tasks ? JSON.stringify(tasks) : null, ts);
    return { id: Number(result.lastInsertRowid), taskId, role, text, tasks, ts };
  }

  /**
   * Queue picked tasks from a "Plan tasks" reply, as one agent task per group of picks:
   * per session the planner suggested (`sessions`), per step (`separate`), or all in one
   * (`together`). A group waits for the earlier picks it builds on.
   * Each suggestion is queued once: picking it again does nothing. Returns the new tasks.
   */
  queueSuggested(
    taskId: string,
    messageId: number,
    picks: number[],
    defaults: Pick<NewTask, "agent"> & Partial<NewTask>,
    how: QueueHow = "sessions",
    /** Your model pick per step (overrides the planner's suggestion). */
    models: Record<number, Model> = {},
  ): Task[] {
    const conversation = this.get(taskId);
    const message = this.messages(taskId).find((m) => m.id === messageId);
    if (!conversation || !message?.tasks) throw new Error("No task list to queue from");
    const tasks = message.tasks.map((t) => ({ ...t }));
    const chosen = [...new Set(picks)]
      .sort((a, b) => a - b)
      .filter((i) => tasks[i] && !tasks[i].queued);
    const groups = new Map<string, number[]>();
    for (const i of chosen) {
      const key =
        how === "together"
          ? "all"
          : how === "sessions"
            ? `s${tasks[i]?.session ?? `t${i}`}`
            : `t${i}`;
      groups.set(key, [...(groups.get(key) ?? []), i]);
    }

    const created: Task[] = [];
    for (const group of groups.values()) {
      const steps = group.map((i) => tasks[i] as SuggestedTask);
      const first = steps[0] as SuggestedTask;
      const single = steps.length === 1;
      const name =
        how === "sessions" && first.sessionTitle
          ? `${first.sessionTitle}: ${steps.map((t) => t.title).join(", ")}`
          : `${first.title} (+${steps.length - 1} more, one agent)`;
      // One agent runs the group: it gets the strongest model any of its steps needs.
      const model = group
        .map((i) => models[i] ?? tasks[i]?.model)
        .filter((m): m is Model => Boolean(m))
        .sort((a, b) => MODELS.indexOf(a) - MODELS.indexOf(b))[0];
      const task = this.create({
        mode: "single",
        ...defaults,
        ...(model ? { model } : {}),
        domain: conversation.domain,
        project: conversation.project,
        kind: "build",
        title: (single ? first.title : name).slice(0, 120),
        goal: single ? first.goal : combineSteps(steps),
        // Earlier picks it builds on, as the tasks they became; its own steps aren't queued yet.
        after: group
          .flatMap((i) => tasks[i]?.after ?? [])
          .map((j) => tasks[j]?.queued)
          .filter((id): id is string => Boolean(id)),
      });
      for (const i of group) (tasks[i] as SuggestedTask).queued = task.id;
      created.push(task);
    }
    this.db
      .prepare("UPDATE messages SET tasks = ? WHERE id = ?")
      .run(JSON.stringify(tasks), messageId);
    if (created.length > 0) {
      this.event(
        taskId,
        "log",
        `Queued ${created.map((t) => t.id).join(", ")} from the task list.`,
      );
    }
    return created;
  }

  messages(taskId: string): Message[] {
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE task_id = ? ORDER BY id")
      .all(taskId) as Row[];
    return rows.map((r) => ({
      id: Number(r.id),
      taskId: String(r.task_id),
      role: r.role === "you" ? "you" : "agent",
      text: String(r.text),
      tasks: typeof r.tasks === "string" ? (JSON.parse(r.tasks) as SuggestedTask[]) : null,
      ts: String(r.ts),
    }));
  }

  /** Your verdict on a task the agent finished. */
  review(id: string, review: Review, note: string | null = null): Task {
    const task = this.get(id);
    if (!task) throw new Error(`Task ${id} not found`);
    if (task.status !== "done")
      throw new Error(`${id} is ${task.status}; only finished work can be reviewed`);
    this.event(
      id,
      "log",
      `${review === "accepted" ? "Accepted" : "Rejected"} by you${note ? `: ${note}` : ""}`,
    );
    // A reject reason is the cheapest lesson there is: offer it for memory, in your own words.
    if (review === "rejected" && note?.trim()) {
      this.addProposal(task, rejectLesson(task.id, note), {
        status: "pending",
        reviewReasons: [
          "From your reject note: keep it only if it's a general preference, not a one-off fix",
        ],
      });
    }
    return this.update(id, { review, reviewNote: note });
  }

  /**
   * Tell a task's agent something, optionally moving it to another model. A running agent gets
   * it after its current action; a waiting one when it starts.
   */
  sendToAgent(id: string, text: string, model?: Model): Task {
    const task = this.get(id);
    if (!task) throw new Error(`Task ${id} not found`);
    if (isConversation(task.kind)) throw new Error("Reply in the conversation instead.");
    const finished = task.status === "done" || task.status === "failed";
    if (!finished && !["queued", "planning", "running", "checking"].includes(task.status)) {
      throw new Error("This task was stopped: start a new task instead.");
    }
    const note = text.trim().slice(0, 4000);
    const switching = model && model !== task.model;
    if (!note && (finished || !switching)) throw new Error("Write a message first");
    if (note) this.event(id, "you", note);
    if (switching) this.event(id, "log", `Switching the agent to ${model}.`);
    const nudge = [task.nudge, note || `Carry on, now on ${model}.`].filter(Boolean).join("\n\n");
    const update = { nudge, ...(switching ? { model } : {}) };
    if (!finished) return this.update(id, update);
    // Finished: the same session wakes up once to answer (or, before you accept, to change it).
    this.event(id, "status", "queued");
    return this.update(id, {
      ...update,
      followUp: true,
      status: "queued",
      error: null,
      stopRequested: false,
    });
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

  addProposal(
    task: Pick<Task, "id" | "domain" | "project">,
    draft: ProposalDraft,
    state: { status: ProposalStatus; reviewReasons?: string[]; commit?: string | null },
  ): MemoryProposal {
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO memory_proposals
          (task_id, domain, project, target, kind, source, reason, content, status, review_reasons, replace_file, commit_sha, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        task.id,
        task.domain,
        task.project,
        draft.target,
        draft.kind,
        draft.source,
        draft.reason,
        draft.content,
        state.status,
        JSON.stringify(state.reviewReasons ?? []),
        draft.replace ? 1 : 0,
        state.commit ?? null,
        new Date().toISOString(),
      );
    const added = this.proposal(Number(lastInsertRowid));
    if (!added) throw new Error("proposal insert failed");
    return added;
  }

  proposals(status: ProposalStatus, limit = 100): MemoryProposal[] {
    const order = status === "pending" ? "ASC" : "DESC";
    return (
      this.db
        .prepare(`SELECT * FROM memory_proposals WHERE status = ? ORDER BY id ${order} LIMIT ?`)
        .all(status, limit) as Row[]
    ).map(toProposal);
  }

  proposal(id: number): MemoryProposal | undefined {
    const row = this.db.prepare("SELECT * FROM memory_proposals WHERE id = ?").get(id) as
      | Row
      | undefined;
    return row && toProposal(row);
  }

  setProposal(id: number, patch: { status: ProposalStatus; commit?: string | null }): void {
    this.db
      .prepare(
        "UPDATE memory_proposals SET status = ?, commit_sha = COALESCE(?, commit_sha) WHERE id = ?",
      )
      .run(patch.status, patch.commit ?? null, id);
  }

  close(): void {
    this.db.close();
  }
}

function toProposal(r: Row): MemoryProposal {
  return {
    id: Number(r.id),
    taskId: String(r.task_id),
    domain: String(r.domain),
    project: String(r.project),
    target: String(r.target),
    kind: r.kind as MemoryProposal["kind"],
    source: r.source as MemoryProposal["source"],
    reason: String(r.reason),
    content: String(r.content),
    replace: r.replace_file === 1,
    status: r.status as ProposalStatus,
    reviewReasons: JSON.parse(String(r.review_reasons)) as string[],
    commit: r.commit_sha === null ? null : String(r.commit_sha),
    createdAt: String(r.created_at),
  };
}
