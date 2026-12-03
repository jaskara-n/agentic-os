import type { Status } from "@aos/core/client";

export const STATUS_LABEL: Record<Status, string> = {
  queued: "Queued",
  planning: "Writing plan",
  awaiting_approval: "Needs you",
  running: "Running",
  checking: "Checking",
  done: "Done",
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
