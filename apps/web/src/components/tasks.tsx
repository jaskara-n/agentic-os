import { ACTIVE, doneWhen, type Task } from "@aos/core/client";
import { ArrowRight, CircleCheck, FileCode2, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { Inline, Markdown } from "@/components/markdown";
import {
  AgentMark,
  Button,
  buttonLink,
  Chip,
  Panel,
  RoundMeter,
  StatusIcon,
} from "@/components/ui";
import { approvePlan, stopTask } from "@/lib/actions";
import { ago, duration, usd } from "@/lib/format";

/** Lines under "## <name>" in the fixed plan template. */
export function planSection(plan: string | null, name: string): string {
  const match = (plan ?? "")
    .split(/^## /m)
    .find((s) => s.toLowerCase().startsWith(name.toLowerCase()));
  return (match ?? "").split("\n").slice(1).join("\n").trim();
}

/** File paths the plan says it will touch, for chips. */
function planFiles(plan: string | null): string[] {
  const text = planSection(plan, "Files");
  const found = [...text.matchAll(/`([^`]+\.[\w]+)`/g)].map((m) => m[1] ?? "");
  return [...new Set(found)].slice(0, 6);
}

export function ApprovalCard({ task }: { task: Task }) {
  if (task.kind !== "build") {
    return (
      <Panel className="enter overflow-hidden border-signal/40">
        <div className="flex items-center gap-2.5 border-b border-signal/20 bg-signal/[0.06] px-4 py-2.5">
          <StatusIcon status="awaiting_approval" />
          <span className="text-[13px] font-semibold text-signal">Your turn</span>
          <span className="text-xs text-muted">
            {task.kind === "chat"
              ? "A conversation is waiting for your reply"
              : `Questions toward the ${task.kind === "design" ? "system design" : "product spec"}`}
          </span>
          <span className="ml-auto text-xs text-faint">{ago(task.updatedAt)}</span>
        </div>
        <div className="flex items-center gap-3 p-4">
          <AgentMark agent={task.agent} size="md" />
          <Link
            href={`/tasks/${task.id}`}
            className="line-clamp-2 min-w-0 flex-1 text-[15px] font-semibold leading-snug hover:underline"
          >
            <Inline text={task.title} />
          </Link>
          <Link href={`/tasks/${task.id}`} className={buttonLink("primary")}>
            Reply
          </Link>
        </div>
      </Panel>
    );
  }
  const steps = planSection(task.plan, "Steps");
  const risks = planSection(task.plan, "Risks");
  const checklist = doneWhen(task.plan);
  const files = planFiles(task.plan);
  return (
    <Panel className="enter overflow-hidden border-signal/40">
      <div className="flex items-center gap-2.5 border-b border-signal/20 bg-signal/[0.06] px-4 py-2.5">
        <StatusIcon status="awaiting_approval" />
        <span className="text-[13px] font-semibold text-signal">Plan ready for review</span>
        <span className="text-xs text-muted">Nothing changes until you approve</span>
        <span className="ml-auto text-xs text-faint">{ago(task.updatedAt)}</span>
      </div>
      <div className="space-y-4 p-4">
        <div className="flex items-start gap-3">
          <AgentMark agent={task.agent} size="md" />
          <div className="min-w-0 flex-1">
            <Link
              href={`/tasks/${task.id}`}
              className="line-clamp-2 text-[15px] font-semibold leading-snug hover:underline"
            >
              <Inline text={task.title} />
            </Link>
            <p className="mt-0.5 text-xs text-muted">
              {task.project} · {task.agent}
              {task.account ? ` (${task.account})` : ""} ·{" "}
              {task.mode === "loop" ? `up to ${task.maxIterations} rounds` : "one run"}
              {task.budgetUsd ? ` · limit ${usd(task.budgetUsd)}` : ""}
            </p>
          </div>
        </div>
        {steps && (
          <div className="rounded-lg border border-line bg-canvas/60 px-4 py-3">
            <Markdown>{steps}</Markdown>
          </div>
        )}
        <div className="rounded-lg border border-line px-4 py-3">
          <p className="mb-1.5 text-xs font-semibold text-muted">Done when</p>
          {checklist.length > 0 ? (
            <ul className="space-y-1 text-[13px]">
              {checklist.map((item) => (
                <li key={item} className="flex gap-2">
                  <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden />
                  <Inline text={item} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-signal">
              No checklist, so it can't be approved. Reject it and run the task again.
            </p>
          )}
        </div>
        {(files.length > 0 || risks) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {files.map((f) => (
              <Chip key={f}>
                <FileCode2 className="size-3" aria-hidden />
                <span className="font-mono">{f}</span>
              </Chip>
            ))}
            {risks && (
              <Chip className="border-signal/30 text-signal">
                <ShieldAlert className="size-3" aria-hidden />
                {risks.split("\n").filter((l) => l.trim()).length} risks noted
              </Chip>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <form action={approvePlan.bind(null, task.id)}>
            <Button variant="signal" disabled={checklist.length === 0}>
              Approve and run
            </Button>
          </form>
          <Link href={`/tasks/${task.id}`} className={buttonLink("quiet")}>
            Read full plan
          </Link>
          <form action={stopTask.bind(null, task.id)} className="ml-auto">
            <Button variant="danger">Reject</Button>
          </form>
        </div>
      </div>
    </Panel>
  );
}

/** A running agent: run track, what it's doing right now, time and cost. */
export function LiveRun({ task, activity }: { task: Task; activity: string | null }) {
  return (
    <Link
      href={`/tasks/${task.id}`}
      className="enter group block rounded-xl border border-line bg-surface p-4 transition hover:border-line-strong"
    >
      <div className="flex items-center gap-3">
        <AgentMark agent={task.agent} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold">
            <Inline text={task.title} />
          </p>
          <p className="text-xs text-muted">
            {task.project} ·{" "}
            {task.status === "planning"
              ? "writing a plan"
              : task.status === "checking"
                ? "running the check"
                : `round ${Math.max(task.iterations, 1)} of ${task.maxIterations}`}
          </p>
        </div>
        <div className="text-right text-xs tabular-nums text-muted">
          <p className="font-medium text-ink">{duration(task.createdAt)}</p>
          <p>{usd(task.costUsd)}</p>
        </div>
      </div>
      <RoundMeter task={task} className="mt-3" />
      <p className="mt-2.5 flex items-center gap-2 truncate font-mono text-xs text-muted">
        <span className="live-dot size-1.5 shrink-0 rounded-full bg-live" aria-hidden />
        <span className="truncate">{activity?.split("\n")[0] ?? "Starting…"}</span>
      </p>
    </Link>
  );
}

/** Dense list row: status, id, title, project, agent, rounds, cost, time. */
export function TaskRow({ task }: { task: Task }) {
  return (
    <li>
      <Link
        href={`/tasks/${task.id}`}
        className="group grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-2.5 transition hover:bg-raised/60 sm:grid-cols-[auto_4.5rem_1fr_auto_auto_4rem_4.5rem]"
      >
        <StatusIcon status={task.status} review={task.review} />
        <span className="hidden font-mono text-xs text-faint sm:block">{task.id}</span>
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium">
            <Inline text={task.title} />
          </span>
          <span className="block truncate text-xs text-muted sm:hidden">
            {task.project} · {usd(task.costUsd)} · {ago(task.updatedAt)}
          </span>
        </span>
        <span className="hidden sm:block">
          <Chip>{task.project}</Chip>
        </span>
        <span className="hidden sm:block">
          <AgentMark agent={task.agent} />
        </span>
        <span className="hidden text-right text-xs tabular-nums text-muted sm:block">
          {usd(task.costUsd)}
        </span>
        <span className="text-right text-xs text-faint">{ago(task.updatedAt)}</span>
      </Link>
    </li>
  );
}

export function TaskList({ tasks, empty }: { tasks: Task[]; empty: string }) {
  if (tasks.length === 0)
    return <p className="px-4 py-6 text-center text-[13px] text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {tasks.map((t) => (
        <TaskRow key={t.id} task={t} />
      ))}
    </ul>
  );
}

/** Compact KPI with an optional 7-bar sparkline. */
export function Stat({
  label,
  value,
  sub,
  bars,
  tone = "bg-brand",
}: {
  label: string;
  value: string | number;
  sub?: string;
  bars?: number[];
  tone?: string;
}) {
  const max = Math.max(1, ...(bars ?? []));
  return (
    <div className="flex items-end justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
      <div>
        <dt className="text-xs text-muted">{label}</dt>
        <dd className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight">{value}</dd>
        {sub && <p className="text-[11px] text-faint">{sub}</p>}
      </div>
      {bars && (
        <div className="flex h-8 items-end gap-[3px]" aria-hidden>
          {bars.map((b, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: one bar per day, in order
              key={i}
              className={`w-1.5 rounded-sm ${b > 0 ? tone : "bg-line-strong/60"}`}
              style={{ height: `${Math.max(12, (b / max) * 100)}%` }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function EmptyState() {
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <div
        className="mx-auto mb-6 w-56 space-y-2 rounded-xl border border-line bg-surface p-4 shadow-sm"
        aria-hidden
      >
        {[90, 60, 75].map((w, i) => (
          <div key={w} className="flex items-center gap-2">
            <span
              className={`size-2 rounded-full ${i === 0 ? "live-dot bg-live" : "bg-line-strong"}`}
            />
            <span
              className={`h-1.5 rounded-full ${i === 0 ? "track-live" : "bg-line-strong/70"}`}
              style={{ width: `${w}%` }}
            />
          </div>
        ))}
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">Give your agents something to do</h1>
      <p className="mt-2 text-muted">
        Describe a task, pick an agent and how it proves it's done. You'll watch it run here, and
        anything risky waits for you.
      </p>
      <Link href="/tasks/new" className={`${buttonLink("primary")} mt-6`}>
        Create your first task
        <ArrowRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}

export function isLive(task: Task) {
  return ACTIVE.includes(task.status) && task.status !== "queued";
}
