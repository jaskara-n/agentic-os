import { ACTIVE, type Task } from "@aos/core/client";
import Link from "next/link";
import { Button, Meta, Panel, RoundMeter, StatusText } from "@/components/ui";
import { approvePlan, stopTask } from "@/lib/actions";
import { ago, usd } from "@/lib/format";

export function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-display text-2xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

export function ApprovalCard({ task }: { task: Task }) {
  const steps = planSection(task.plan, "Steps").slice(0, 4);
  return (
    <Panel className="overflow-hidden border-signal/60">
      <div className="flex gap-4 p-5">
        <span className="w-1 shrink-0 rounded-full bg-signal" aria-hidden />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Link
              href={`/tasks/${task.id}`}
              className="font-display text-lg font-semibold hover:underline"
            >
              {task.title}
            </Link>
            <Meta>
              {task.project} with {task.agent}
            </Meta>
          </div>
          <p className="text-sm text-muted">
            The plan is ready. Nothing changes until you approve it.
          </p>
          {steps.length > 0 && (
            <ol className="space-y-1 rounded-lg bg-paper px-4 py-3 text-sm leading-relaxed">
              {steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap gap-2">
            <form action={approvePlan.bind(null, task.id)}>
              <Button variant="signal">Approve and run</Button>
            </form>
            <Link
              href={`/tasks/${task.id}`}
              className="rounded-lg px-3.5 py-2 text-sm font-semibold text-muted hover:text-ink"
            >
              Read full plan
            </Link>
            <form action={stopTask.bind(null, task.id)} className="ml-auto">
              <Button variant="danger">Reject</Button>
            </form>
          </div>
        </div>
      </div>
    </Panel>
  );
}

/** Lines under "## <name>" in the fixed plan template. */
function planSection(plan: string | null, name: string): string[] {
  const match = (plan ?? "")
    .split(/^## /m)
    .find((s) => s.toLowerCase().startsWith(name.toLowerCase()));
  return (match ?? "")
    .split("\n")
    .slice(1)
    .map((l) => l.trim())
    .filter(Boolean);
}

export function TaskSection({
  title,
  tasks,
  empty,
  live,
}: {
  title: string;
  tasks: Task[];
  empty: string;
  live?: boolean;
}) {
  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-semibold">
        {title} <span className="text-muted">{tasks.length || ""}</span>
      </h2>
      {tasks.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <Panel>
          <ul className="divide-y divide-line">
            {tasks.map((t) => (
              <TaskRow key={t.id} task={t} live={live} />
            ))}
          </ul>
        </Panel>
      )}
    </section>
  );
}

export function TaskRow({ task, live }: { task: Task; live?: boolean }) {
  return (
    <li>
      <Link
        href={`/tasks/${task.id}`}
        className="grid gap-2 px-5 py-4 transition hover:bg-paper/60 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-6"
      >
        <div className="min-w-0 space-y-1">
          <p className="truncate font-medium">{task.title}</p>
          <p className="text-sm text-muted">
            {task.domain}/{task.project}, {task.agent}
            {task.mode === "loop" ? `, loop up to ${task.maxIterations}` : ""}
          </p>
          {(live ?? ACTIVE.includes(task.status)) && task.mode === "loop" && (
            <div className="max-w-xs pt-1">
              <RoundMeter task={task} />
            </div>
          )}
        </div>
        <div className="flex items-center gap-5 sm:justify-end">
          <StatusText status={task.status} />
          <span className="w-16 text-right text-sm tabular-nums text-muted">
            {usd(task.costUsd)}
          </span>
          <span className="w-16 text-right text-sm text-muted">{ago(task.updatedAt)}</span>
        </div>
      </Link>
    </li>
  );
}

export function EmptyState() {
  return (
    <div className="mx-auto max-w-lg space-y-5 py-16 text-center">
      <h1 className="font-display text-4xl font-bold tracking-tight">
        Give your agents something to do
      </h1>
      <p className="text-muted">
        Describe a task, pick an agent, and decide how it proves it is done. You will see it here as
        it runs, and anything risky waits for you.
      </p>
      <Link
        href="/tasks/new"
        className="inline-flex rounded-lg bg-ink px-4 py-2.5 font-semibold text-paper hover:opacity-90"
      >
        Create your first task
      </Link>
    </div>
  );
}
