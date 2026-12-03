import { FINISHED, type TaskEvent } from "@aos/core/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { Button, Meta, Panel, RoundMeter, StatusText } from "@/components/ui";
import { approvePlan, stopTask } from "@/lib/actions";
import { getTask } from "@/lib/data";
import { usd } from "@/lib/format";

export default function TaskPage({ params }: PageProps<"/tasks/[id]">) {
  return (
    <Suspense fallback={<Meta>Loading task…</Meta>}>
      <TaskDetail params={params} />
    </Suspense>
  );
}

async function TaskDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getTask(id);
  if (!data) notFound();
  const { task, events } = data;
  const finished = FINISHED.includes(task.status);
  const awaiting = task.status === "awaiting_approval";

  return (
    <div className="space-y-8">
      {!finished && <AutoRefresh />}
      <Link href="/" className="text-sm font-medium text-muted hover:text-ink">
        All tasks
      </Link>

      <header className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="max-w-3xl font-display text-3xl font-bold tracking-tight sm:text-4xl">
            {task.title}
          </h1>
          {!finished && !awaiting && (
            <form action={stopTask.bind(null, task.id)}>
              <Button
                variant="danger"
                className="ring-1 ring-fail/40"
                disabled={task.stopRequested}
              >
                {task.stopRequested ? "Stopping…" : "Stop task"}
              </Button>
            </form>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <StatusText status={task.status} />
          <Meta>
            {task.domain}/{task.project} with {task.agent}
          </Meta>
          {task.branch && <Meta>Branch {task.branch}</Meta>}
        </div>
      </header>

      {task.error && (
        <Panel className="border-fail/50 p-5">
          <p className="font-semibold text-fail">Why it stopped</p>
          <p className="mt-1 text-sm">{task.error}</p>
        </Panel>
      )}

      {task.plan && (
        <Panel className={awaiting ? "border-signal/70" : ""}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="font-display text-lg font-semibold">Plan</h2>
              {awaiting && <p className="text-sm text-muted">Nothing changes until you approve.</p>}
            </div>
            {awaiting && (
              <div className="flex gap-2">
                <form action={stopTask.bind(null, task.id)}>
                  <Button variant="danger">Reject</Button>
                </form>
                <form action={approvePlan.bind(null, task.id)}>
                  <Button variant="signal">Approve and run</Button>
                </form>
              </div>
            )}
          </div>
          <PlanBody plan={task.plan} />
        </Panel>
      )}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
        <Fact label="Rounds">
          {task.iterations} of {task.maxIterations}
          {task.mode === "loop" && (
            <div className="mt-2">
              <RoundMeter task={task} />
            </div>
          )}
        </Fact>
        <Fact label="Cost">
          {usd(task.costUsd)}
          {task.budgetUsd ? <span className="text-muted"> / {usd(task.budgetUsd)}</span> : null}
        </Fact>
        <Fact label="Tokens">
          {fmtK(task.tokensIn)} in, {fmtK(task.tokensOut)} out
        </Fact>
        <Fact label="Done when">
          {task.checkCmd ? <code className="text-sm">{task.checkCmd}</code> : "You review it"}
        </Fact>
      </dl>

      <Panel className="p-5">
        <h2 className="mb-2 font-display text-lg font-semibold">Goal</h2>
        <p className="max-w-[70ch] whitespace-pre-wrap leading-relaxed">{task.goal}</p>
      </Panel>

      <Panel>
        <h2 className="border-b border-line px-5 py-4 font-display text-lg font-semibold">
          Activity
        </h2>
        <ol className="max-h-[36rem] space-y-1.5 overflow-y-auto px-5 py-4 text-sm leading-relaxed">
          {events.map((e) => (
            <EventLine key={e.id} event={e} />
          ))}
        </ol>
      </Panel>
    </div>
  );
}

function fmtK(n: number) {
  return n < 1000 ? String(n) : `${(n / 1000).toFixed(1)}k`;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-surface p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 font-display text-lg font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

/** Renders the fixed plan template: "## Heading" lines become headings, the rest stays as written. */
function PlanBody({ plan }: { plan: string }) {
  const sections = plan.split(/^## /m).filter((s) => s.trim());
  return (
    <div className="grid gap-5 p-5 sm:grid-cols-2">
      {sections.map((s) => {
        const [head = "", ...rest] = s.split("\n");
        const wide = /steps/i.test(head);
        return (
          <div key={head} className={wide ? "sm:col-span-2" : ""}>
            <h3 className="text-sm font-semibold text-muted">{head.trim()}</h3>
            <p className="mt-1 max-w-[70ch] whitespace-pre-wrap leading-relaxed">
              {rest.join("\n").trim()}
            </p>
          </div>
        );
      })}
    </div>
  );
}

const EVENT_TONE: Record<TaskEvent["type"], string> = {
  status: "font-semibold text-live",
  log: "text-muted",
  agent: "",
  check: "text-ink",
  warning: "text-signal",
  error: "text-fail",
  cost: "text-muted",
};

function EventLine({ event }: { event: TaskEvent }) {
  return (
    <li className="grid grid-cols-[4.5rem_1fr] gap-3">
      <time className="tabular-nums text-muted">{event.ts.slice(11, 19)}</time>
      <span className={`whitespace-pre-wrap break-words ${EVENT_TONE[event.type]}`}>
        {event.type === "status" ? `Status: ${event.message.replace("_", " ")}` : event.message}
      </span>
    </li>
  );
}
