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

/** How the agent checks its work in a browser: none, a headless browser, or your own Chrome (Claude only). */
export const BROWSERS = ["none", "headless", "chrome"] as const;
export type Browser = (typeof BROWSERS)[number];

/** Your verdict on a finished task: the real measure of success. */
export const REVIEWS = ["accepted", "rejected"] as const;
export type Review = (typeof REVIEWS)[number];

/**
 * build = change the code. The rest are conversations, in rounds, that never change code:
 * chat = think it through with you; interview / design = question you until the product spec
 * (wiki/product.md) or the system design (wiki/architecture.md + decisions) can be written.
 */
export const TASK_KINDS = ["build", "chat", "interview", "design"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/**
 * What a conversation is asked to write next: a memory file for you to approve (spec, design,
 * notes) or a list of build tasks to pick from.
 */
export const WRAPS = ["spec", "design", "notes", "tasks"] as const;
export type Wrap = (typeof WRAPS)[number];

export const MESSAGE_ROLES = ["you", "agent"] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];

/** A build task a conversation suggests; you pick which ones to queue. */
export interface SuggestedTask {
  title: string;
  goal: string;
  /** Positions (0-based) of earlier suggestions this one builds on. */
  after?: number[];
  /** The agent session it belongs to (0-based): suggestions in one session go to one agent. */
  session?: number;
  /** The session's name and why its steps belong together (repeated on each of its steps). */
  sessionTitle?: string;
  why?: string;
  /** The model the planner suggests for its session, and why. */
  model?: Model;
  modelWhy?: string;
  /** How the planner suggests running the whole list, and why (repeated on each step). */
  how?: QueueHow;
  howWhy?: string;
  /** The task it became once you queued it. */
  queued?: string;
}

/** How to queue picked suggestions: one agent per session, one per step, or one for all. */
/** Claude models by alias, cheapest last: Opus for hard work, Sonnet for most, Haiku for simple. */
export const MODELS = ["opus", "sonnet", "haiku"] as const;
export type Model = (typeof MODELS)[number];

export const QUEUE_HOW = ["sessions", "separate", "together"] as const;
export type QueueHow = (typeof QUEUE_HOW)[number];

export interface Message {
  id: number;
  taskId: string;
  role: MessageRole;
  text: string;
  /** Build tasks this message suggests (a "Plan tasks" reply), else null. */
  tasks: SuggestedTask[] | null;
  ts: string;
}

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
  kind: TaskKind;
  /** If true, the agent writes a short plan and waits for approval before changing anything. */
  planGate: boolean;
  /** Shell command that proves the task is done (exit 0). Run outside the agent's control. */
  checkCmd: string | null;
  maxIterations: number;
  budgetUsd: number | null;
  /** Agent login to use; null = the project's, else the area's, else "main". Set to the one used once it runs. */
  account: string | null;
  /** Browser checking; null = the project's, else the area's, else none. Set to the one used once it runs. */
  browser: Browser | null;
  status: Status;
  /** Plan to approve (build tasks). */
  plan: string | null;
  /** Legacy: answers to a one-round interview. Conversations keep their rounds as messages. */
  answers: string | null;
  /** A conversation's pending request to write something; null = just reply. */
  wrap: Wrap | null;
  /** Tasks that must be accepted (and merged) before this one starts. */
  after: string[];
  /** Claude model for the lead agent; null = the project's. */
  model: Model | null;
  /** Your message waiting to reach the running agent at its next safe point. */
  nudge: string | null;
  /** A finished task reopened by your message: one more turn of the same session. */
  followUp: boolean;
  iterations: number;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  branch: string | null;
  worktree: string | null;
  stopRequested: boolean;
  error: string | null;
  /** The agent's proof (.task/verify.md): each "done when" item and how it was checked. */
  proof: string | null;
  /** Your verdict once the agent says it's done; null = not reviewed yet. */
  review: Review | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NewTask = Pick<Task, "title" | "goal" | "domain" | "project" | "agent" | "mode"> &
  Partial<
    Pick<
      Task,
      | "planGate"
      | "checkCmd"
      | "maxIterations"
      | "budgetUsd"
      | "account"
      | "browser"
      | "kind"
      | "after"
      | "model"
    >
  >;

export const EVENT_TYPES = [
  "status",
  "log",
  "agent",
  "check",
  "warning",
  "error",
  "cost",
  "you",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface TaskEvent {
  id: number;
  taskId: string;
  ts: string;
  type: EventType;
  message: string;
}
