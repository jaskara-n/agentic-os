import { ACTIVE, FINISHED, systemStatus } from "@aos/core";
import Link from "next/link";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { ApprovalCard, EmptyState, Stat, TaskSection } from "@/components/tasks";
import { Meta, Panel } from "@/components/ui";
import { getTasks, store } from "@/lib/data";
import { usd } from "@/lib/format";

export default function OverviewPage() {
  return (
    <Suspense fallback={<Meta>Loading…</Meta>}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const tasks = await getTasks();
  const status = systemStatus(store);
  const needsYou = tasks.filter((t) => t.status === "awaiting_approval");
  const active = tasks.filter((t) => ACTIVE.includes(t.status));
  const queued = tasks.filter((t) => t.status === "queued");
  const finished = tasks.filter((t) => FINISHED.includes(t.status)).slice(0, 6);
  const today = new Date().toISOString().slice(0, 10);
  const spentToday = tasks
    .filter((t) => t.createdAt.startsWith(today))
    .reduce((s, t) => s + t.costUsd, 0);

  const alerts = [
    status.workers.every((w) => !w.online) &&
      (queued.length > 0
        ? `${queued.length} queued but no worker is running. Start one with npm run aos -- worker.`
        : "No worker is running. Queued tasks wait until you start one."),
    status.logins.some((l) => !l.loggedIn) &&
      `${status.logins.filter((l) => !l.loggedIn).length} agent logins missing. See Settings.`,
    status.memoryIssues > 0 &&
      `${status.memoryIssues} memory files need attention (too long or hidden characters).`,
  ].filter((a): a is string => Boolean(a));

  if (tasks.length === 0) return <EmptyState />;

  return (
    <div className="space-y-12">
      <AutoRefresh />
      <header className="flex flex-wrap items-end justify-between gap-6">
        <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">
          {needsYou.length > 0
            ? `${needsYou.length} ${needsYou.length === 1 ? "task needs" : "tasks need"} you`
            : active.length > 0
              ? `${active.length} running`
              : "All quiet"}
        </h1>
        <dl className="flex gap-8 text-sm">
          <Stat label="Running" value={active.length} />
          <Stat label="Queued" value={queued.length} />
          <Stat label="Spent today" value={usd(spentToday)} />
        </dl>
      </header>

      {alerts.length > 0 && (
        <Panel className="border-signal/50 p-4">
          <ul className="space-y-1 text-sm">
            {alerts.map((a) => (
              <li key={a} className="flex gap-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-signal" aria-hidden />
                {a}
              </li>
            ))}
          </ul>
          <Link
            href="/settings"
            className="mt-2 inline-block text-sm font-semibold text-muted hover:text-ink"
          >
            Open settings
          </Link>
        </Panel>
      )}

      {needsYou.length > 0 && (
        <section aria-label="Needs you" className="space-y-3">
          {needsYou.map((t) => (
            <ApprovalCard key={t.id} task={t} />
          ))}
        </section>
      )}

      <TaskSection
        title="Running"
        tasks={active}
        empty="Nothing running. Queued tasks start as soon as a worker is free."
        live
      />
      <TaskSection title="Up next" tasks={queued} empty="The queue is empty." />
      <TaskSection
        title="Recently finished"
        tasks={finished}
        empty="Finished tasks show up here."
      />
      {finished.length > 0 && (
        <Link href="/tasks" className="text-sm font-semibold text-muted hover:text-ink">
          See all tasks
        </Link>
      )}
    </div>
  );
}
