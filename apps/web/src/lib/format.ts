import type { Review, Status, TaskKind } from "@aos/core/client";

export const STATUS_LABEL: Record<Status, string> = {
  queued: "Queued",
  planning: "Writing plan",
  awaiting_approval: "Needs you",
  running: "Running",
  checking: "Checking",
  done: "Ready for review",
  failed: "Failed",
  cancelled: "Stopped",
};

/** Text colour per status; the same hue is used for dots and rails. */
export const STATUS_COLOR: Record<Status, string> = {
  queued: "text-muted",
  planning: "text-live",
  awaiting_approval: "text-signal",
  running: "text-live",
  checking: "text-live",
  done: "text-ok",
  failed: "text-fail",
  cancelled: "text-muted",
};

/** Label and colour for a task: a reviewed "done" shows your verdict instead. */
/** How a conversation reads: it thinks, then waits on your turn, and ends rather than "done". */
const CONVERSATION_LABEL: Partial<Record<Status, string>> = {
  queued: "Thinking",
  planning: "Thinking",
  awaiting_approval: "Your turn",
  done: "Ended",
};

export function statusLook(
  status: Status,
  review?: Review | null,
  kind?: TaskKind,
): { label: string; color: string } {
  const talk = kind && kind !== "build" ? CONVERSATION_LABEL[status] : undefined;
  if (talk) return { label: talk, color: STATUS_COLOR[status] };
  if (status === "done" && review === "accepted") return { label: "Accepted", color: "text-ok" };
  if (status === "done" && review === "rejected") return { label: "Rejected", color: "text-fail" };
  return { label: STATUS_LABEL[status], color: STATUS_COLOR[status] };
}

export function usd(n: number): string {
  return n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`;
}

export function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** Elapsed time since `iso`, e.g. "42s", "3m 05s", "1h 12m". */
export function duration(iso: string, until: string | number = Date.now()): string {
  const end = typeof until === "string" ? new Date(until).getTime() : until;
  const s = Math.max(0, Math.round((end - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}
