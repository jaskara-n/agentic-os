import { FINISHED, getMetrics, systemStatus } from "@aos/core";
import { AlertTriangle, ArrowRight, Brain, KeyRound, Radio, ServerOff } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { ApprovalCard, EmptyState, isLive, LiveRun, Stat, TaskList } from "@/components/tasks";
import { buttonLink, Meta, PageHeader, Panel, PanelHeader } from "@/components/ui";
import { getTasks, latestActivity, store } from "@/lib/data";
import { usd } from "@/lib/format";

export const metadata = { title: "Overview" };

export default function OverviewPage() {
  return (
    <Suspense fallback={<Meta>Loading…</Meta>}>
      <Overview />
    </Suspense>
  );
}

function pct(rate: number | null) {
  return rate === null ? "–" : `${Math.round(rate * 100)}%`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

async function Overview() {
  const tasks = await getTasks();
  if (tasks.length === 0) return <EmptyState />;

  const status = systemStatus(store);
  const metrics = getMetrics(store, 7);
  const pendingMemory = store.proposals("pending").length;
  const needsYou = tasks.filter((t) => t.status === "awaiting_approval");
  const conversations = needsYou.filter((t) => t.kind !== "build");
  const plans = needsYou.filter((t) => t.kind === "build");
  const toReview = tasks.filter((t) => t.status === "done" && !t.review && t.kind === "build");
  const live = tasks.filter(isLive);
  const queued = tasks.filter((t) => t.status === "queued");
  const finished = tasks
    .filter((t) => FINISHED.includes(t.status) && !toReview.includes(t))
    .slice(0, 8);
  const today = new Date().toISOString().slice(0, 10);
  const spentToday = tasks
    .filter((t) => t.createdAt.startsWith(today))
    .reduce((s, t) => s + t.costUsd, 0);
  const missingLogins = status.logins.filter((l) => !l.loggedIn);
  const noWorker = status.workers.every((w) => !w.online);

  const alerts = [
    noWorker && {
      icon: ServerOff,
      text:
        queued.length > 0
          ? `${queued.length} queued, but no worker is running`
          : "No worker is running",
      hint: "npm run aos -- worker",
      href: "/settings",
    },
    missingLogins.length > 0 && {
      icon: KeyRound,
      text: `${missingLogins.length} agent ${missingLogins.length === 1 ? "account isn't" : "accounts aren't"} signed in`,
      hint: missingLogins[0]?.loginCommand,
      href: "/settings",
    },
    pendingMemory > 0 && {
      icon: Brain,
      text: `${pendingMemory} memory ${pendingMemory === 1 ? "suggestion needs" : "suggestions need"} you`,
      href: "/memory",
    },
    status.memoryIssues > 0 && {
      icon: AlertTriangle,
      text: `${status.memoryIssues} memory files need attention`,
      href: "/settings",
    },
  ].filter((a) => a !== false);

  const summary = [
    plans.length > 0 && `${plans.length} ${plans.length === 1 ? "plan" : "plans"} to approve`,
    conversations.length > 0 &&
      `${conversations.length} ${conversations.length === 1 ? "conversation" : "conversations"} waiting for you`,
    toReview.length > 0 && `${toReview.length} ready for review`,
    live.length > 0 && `${live.length} running`,
    queued.length > 0 && `${queued.length} queued`,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <AutoRefresh />
      <PageHeader
        title={greeting()}
        description={
          summary.length > 0 ? `${summary.join(", ")}.` : "All quiet. Nothing needs you right now."
        }
        actions={
          <Link href="/tasks/new" className={`${buttonLink("primary")} max-sm:hidden`}>
            New task
          </Link>
        }
      />

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Finished, last 7 days"
          value={metrics.totals.done}
          sub={`${metrics.totals.failed} failed · ${pct(metrics.totals.checkPassRate)} pass their check`}
          bars={metrics.days.map((d) => d.done)}
          tone="bg-ok"
        />
        <Stat
          label="Accepted by you"
          value={pct(metrics.totals.successRate)}
          sub={
            metrics.totals.accepted + metrics.totals.rejected === 0
              ? "Nothing reviewed yet"
              : `${metrics.totals.accepted} kept, ${metrics.totals.rejected} rejected`
          }
        />
        <Stat
          label="Usage today"
          value={usd(spentToday)}
          sub="API-price estimate, not billed"
          bars={metrics.days.map((d) => d.costUsd)}
        />
        <Stat
          label="Usage per accepted task"
          value={metrics.totals.costPerSuccess === null ? "–" : usd(metrics.totals.costPerSuccess)}
          sub="last 7 days"
        />
      </dl>

      {alerts.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {alerts.map((a) => (
            <li key={a.text}>
              <Link
                href={a.href}
                className="flex items-center gap-3 rounded-xl border border-signal/30 bg-signal/[0.06] px-3.5 py-2.5 transition hover:border-signal/50"
              >
                <a.icon className="size-4 shrink-0 text-signal" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium">{a.text}</span>
                  {"hint" in a && a.hint && (
                    <span className="block truncate font-mono text-[11px] text-muted">
                      {a.hint}
                    </span>
                  )}
                </span>
                <ArrowRight className="size-4 text-faint" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {needsYou.length > 0 && (
        <section aria-label="Needs you" className="space-y-3">
          {needsYou.map((t) => (
            <ApprovalCard key={t.id} task={t} />
          ))}
        </section>
      )}

      <section aria-labelledby="live" className="space-y-3">
        <div className="flex items-center gap-2">
          <Radio className={`size-4 ${live.length ? "text-live" : "text-faint"}`} aria-hidden />
          <h2 id="live" className="text-[13px] font-semibold">
            Live runs
          </h2>
          <span className="text-xs text-faint">{live.length}</span>
        </div>
        {live.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-[13px] text-muted">
            No agents running.{" "}
            {queued.length > 0
              ? "Queued tasks start as soon as a worker is free."
              : "Start one with New task, or press C."}
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {live.map((t) => (
              <LiveRun key={t.id} task={t} activity={latestActivity(t.id)} />
            ))}
          </div>
        )}
      </section>

      {toReview.length > 0 && (
        <Panel className="border-ok/30">
          <PanelHeader title="Ready for review" count={toReview.length} />
          <TaskList tasks={toReview} empty="" />
        </Panel>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Panel>
          <PanelHeader title="Up next" count={queued.length} />
          <TaskList tasks={queued} empty="The queue is empty." />
        </Panel>
        <Panel>
          <PanelHeader
            title="Recently finished"
            count={finished.length}
            action={
              <Link href="/tasks" className="text-xs font-medium text-muted hover:text-ink">
                All tasks
              </Link>
            }
          />
          <TaskList tasks={finished} empty="Finished tasks show up here." />
        </Panel>
      </div>
    </div>
  );
}
