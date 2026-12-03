import { ACTIVE, type Status, type Task } from "@aos/core/client";
import type { ComponentProps, ReactNode } from "react";
import { STATUS_COLOR, STATUS_LABEL } from "@/lib/format";

export function StatusText({ status }: { status: Status }) {
  const live = ACTIVE.includes(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-sm font-medium ${STATUS_COLOR[status]}`}
    >
      <span className={`size-2 rounded-full bg-current ${live ? "live-dot" : ""}`} aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Segmented meter: one segment per loop round. */
export function RoundMeter({ task }: { task: Task }) {
  const total = Math.max(task.maxIterations, 1);
  return (
    <div className="flex gap-1" role="img" aria-label={`Round ${task.iterations} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional and never reorder
          key={i}
          className={`h-1.5 flex-1 rounded-full ${
            i < task.iterations
              ? "bg-live"
              : i === task.iterations && ACTIVE.includes(task.status)
                ? "bg-live/40 live-dot"
                : "bg-line"
          }`}
        />
      ))}
    </div>
  );
}

export function Meta({ children }: { children: ReactNode }) {
  return <span className="text-sm text-muted">{children}</span>;
}

const BUTTON = {
  primary: "bg-ink text-paper hover:opacity-90",
  signal: "bg-signal text-[#1d1403] hover:brightness-105",
  quiet: "text-muted hover:text-ink hover:bg-line/50",
  danger: "text-fail hover:bg-fail/10",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof BUTTON }) {
  return (
    <button
      className={`inline-flex items-center justify-center rounded-lg px-3.5 py-2 text-sm font-semibold transition disabled:pointer-events-none disabled:opacity-50 ${BUTTON[variant]} ${className}`}
      {...props}
    />
  );
}

export const inputClass =
  "w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-[15px] outline-none transition placeholder:text-muted/70 focus:border-live focus:ring-2 focus:ring-live/20";

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed in as children
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-[13px] leading-snug text-muted">{hint}</span>}
    </label>
  );
}

export function Panel({ className = "", ...props }: ComponentProps<"section">) {
  return <section className={`rounded-xl border border-line bg-surface ${className}`} {...props} />;
}
