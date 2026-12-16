import {
  ACTIVE,
  type Agent,
  type Review,
  type Status,
  type Task,
  type TaskKind,
} from "@aos/core/client";
import type { ComponentProps, ReactNode } from "react";
import { statusLook } from "@/lib/format";

/**
 * One glyph per state, readable without colour: dashed ring = queued, spinning arc = working,
 * diamond = needs you, open check = ready for review, filled check = accepted,
 * cross = failed or rejected, slash = stopped.
 */
export function StatusIcon({
  status,
  review,
  className = "",
}: {
  status: Status;
  review?: Review | null;
  className?: string;
}) {
  const base = `size-4 shrink-0 ${statusLook(status, review).color} ${className}`;
  const shape = status === "done" && review === "rejected" ? "failed" : status;
  if (status === "done" && !review) {
    return (
      <svg viewBox="0 0 16 16" className={base} aria-hidden>
        <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path
          d="m5.2 8.2 1.9 1.9 3.8-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  switch (shape) {
    case "queued":
      return (
        <svg viewBox="0 0 16 16" className={base} aria-hidden>
          <circle
            cx="8"
            cy="8"
            r="6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="2.4 2.2"
          />
        </svg>
      );
    case "planning":
    case "running":
    case "checking":
      return (
        <svg viewBox="0 0 16 16" className={base} aria-hidden>
          <circle
            cx="8"
            cy="8"
            r="6"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.25"
            strokeWidth="1.8"
          />
          <path
            d="M8 2a6 6 0 0 1 6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            className="spin"
          />
        </svg>
      );
    case "awaiting_approval":
      return (
        <svg viewBox="0 0 16 16" className={base} aria-hidden>
          <path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="currentColor" />
          <path
            d="M8 5v3.4M8 10.6v.1"
            stroke="var(--surface)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
    case "done":
      return (
        <svg viewBox="0 0 16 16" className={base} aria-hidden>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path
            d="m5 8.2 2 2 4-4.2"
            fill="none"
            stroke="var(--surface)"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "failed":
      return (
        <svg viewBox="0 0 16 16" className={base} aria-hidden>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path
            d="m5.6 5.6 4.8 4.8m0-4.8-4.8 4.8"
            stroke="var(--surface)"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 16 16" className={base} aria-hidden>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="m4.2 11.8 7.6-7.6"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function StatusText({
  status,
  review,
  kind,
}: {
  status: Status;
  review?: Review | null;
  kind?: TaskKind;
}) {
  const look = statusLook(status, review, kind);
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] font-medium ${look.color}`}>
      <StatusIcon status={status} review={review} />
      {look.label}
    </span>
  );
}

/** Pill with a status glyph, for headers. */
export function StatusBadge({
  status,
  review,
  kind,
}: {
  status: Status;
  review?: Review | null;
  kind?: TaskKind;
}) {
  const look = statusLook(status, review, kind);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-current/25 bg-current/10 px-2.5 py-1 text-xs font-semibold ${look.color}`}
    >
      <StatusIcon status={status} review={review} className="size-3.5" />
      {look.label}
    </span>
  );
}

const AGENT_STYLE: Record<Agent, { letter: string; className: string; name: string }> = {
  claude: {
    letter: "C",
    className: "bg-[#d97757]/15 text-[#c4623f] dark:text-[#e8916f]",
    name: "Claude",
  },
  codex: { letter: "X", className: "bg-ink/10 text-ink", name: "Codex" },
};

/** Small square glyph for the agent running a task (a letter, not a vendor logo). */
export function AgentMark({ agent, size = "sm" }: { agent: Agent; size?: "sm" | "md" }) {
  const s = AGENT_STYLE[agent];
  return (
    <span
      title={s.name}
      className={`inline-grid shrink-0 place-items-center rounded-md font-mono font-bold ${s.className} ${size === "md" ? "size-7 text-[13px]" : "size-5 text-[10px]"}`}
    >
      {s.letter}
    </span>
  );
}

export function agentName(agent: Agent): string {
  return AGENT_STYLE[agent].name;
}

/**
 * Run track: one segment per round. Done rounds solid, the live round animated, the rest empty.
 */
export function RoundMeter({ task, className = "" }: { task: Task; className?: string }) {
  const total = Math.max(task.maxIterations, 1);
  const live = ACTIVE.includes(task.status) && task.status !== "queued";
  return (
    <div
      className={`flex gap-[3px] ${className}`}
      role="img"
      aria-label={`Round ${task.iterations} of ${total}`}
    >
      {Array.from({ length: total }, (_, i) => {
        const done = i < task.iterations - (live ? 1 : 0);
        const current = live && i === Math.max(task.iterations - 1, 0);
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional and never reorder
            key={i}
            className={`h-1.5 flex-1 rounded-full ${current ? "track-live" : done ? (task.status === "failed" ? "bg-fail/70" : "bg-live") : "bg-line-strong/60"}`}
          />
        );
      })}
    </div>
  );
}

export function Meta({ children }: { children: ReactNode }) {
  return <span className="text-[13px] text-muted">{children}</span>;
}

export function Chip({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border border-line bg-raised px-1.5 py-0.5 text-xs font-medium text-muted ${className}`}
    >
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid min-w-5 place-items-center rounded border border-line-strong bg-surface px-1 font-sans text-[11px] font-medium text-faint shadow-[0_1px_0_var(--line-strong)]">
      {children}
    </kbd>
  );
}

const BUTTON = {
  primary: "bg-ink text-canvas shadow-sm hover:opacity-90",
  signal: "bg-signal text-[#1d1403] shadow-sm hover:brightness-105",
  secondary: "border border-line-strong bg-surface text-ink shadow-xs hover:bg-raised",
  quiet: "text-muted hover:bg-raised hover:text-ink",
  danger: "text-fail hover:bg-fail/10",
};

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof BUTTON; size?: "sm" | "md" }) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ${size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-[13px]"} ${BUTTON[variant]} ${className}`}
      {...props}
    />
  );
}

export const buttonLink = (variant: keyof typeof BUTTON = "secondary") =>
  `inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition ${BUTTON[variant]}`;

export const inputClass =
  "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm outline-none transition placeholder:text-faint focus:border-brand focus:ring-3 focus:ring-brand/15";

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
      <span className="text-[13px] font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs leading-snug text-muted">{hint}</span>}
    </label>
  );
}

export function Panel({ className = "", ...props }: ComponentProps<"section">) {
  return (
    <section
      className={`rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.03)] ${className}`}
      {...props}
    />
  );
}

/** Card header row: title, optional count and trailing action. */
export function PanelHeader({
  title,
  count,
  action,
  icon,
}: {
  title: string;
  count?: number | string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
      {icon && <span className="text-faint">{icon}</span>}
      <h2 className="text-[13px] font-semibold">{title}</h2>
      {count !== undefined && <span className="text-xs tabular-nums text-faint">{count}</span>}
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}

/** Page title block used on every screen. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {description && <p className="max-w-[70ch] text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}
