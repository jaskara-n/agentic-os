export const AGENTS = ["claude", "codex"] as const;
export type Agent = (typeof AGENTS)[number];

export const MODES = ["single", "loop"] as const;
export type Mode = (typeof MODES)[number];

export const STATUSES = [
  "queued", // waiting for a worker
  "planning", // agent is writing a plan (plan gate on)
  "awaiting_approval", // plan ready, waiting for you
  "running",
  "checking", // running the done-check
  "done",
  "failed",
  "cancelled",
] as const;
export type Status = (typeof STATUSES)[number];

export const ACTIVE: readonly Status[] = ["planning", "running", "checking"];
export const FINISHED: readonly Status[] = ["done", "failed", "cancelled"];

export interface Task {
  id: string;
  title: string;
  goal: string;
  domain: string;
  project: string;
  agent: Agent;
  mode: Mode;
  /** If true, the agent writes a short plan and waits for approval before changing anything. */
  planGate: boolean;
  /** Shell command that proves the task is done (exit 0). Run outside the agent's control. */
  checkCmd: string | null;
  maxIterations: number;
  budgetUsd: number | null;
  status: Status;
  plan: string | null;
  iterations: number;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  branch: string | null;
  worktree: string | null;
  stopRequested: boolean;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NewTask = Pick<Task, "title" | "goal" | "domain" | "project" | "agent" | "mode"> &
  Partial<Pick<Task, "planGate" | "checkCmd" | "maxIterations" | "budgetUsd">>;

export const EVENT_TYPES = ["status", "log", "agent", "check", "warning", "error", "cost"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface TaskEvent {
  id: number;
  taskId: string;
  ts: string;
  type: EventType;
  message: string;
}
