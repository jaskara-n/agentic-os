import type { GroupMetrics } from "@aos/core/client";
import Link from "next/link";
import { Suspense } from "react";
import { CostChart, DayTable, OutcomeChart } from "@/components/charts";
import { Meta, PageHeader, Panel } from "@/components/ui";
import { getMetricsData } from "@/lib/data";
import { usd } from "@/lib/format";

const RANGES = [7, 30, 90];

export default function MetricsPage({ searchParams }: PageProps<"/metrics">) {
  return (
    <div className="space-y-6">
      <PageHeader title="Metrics" />
      <Suspense fallback={<Meta>Loading metrics…</Meta>}>
        <MetricsView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function MetricsView({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { days: param } = await searchParams;
  const days = RANGES.includes(Number(param)) ? Number(param) : 30;
  const m = await getMetricsData(days);
  const t = m.totals;

  const tiles = [
    { label: "Tasks", value: String(t.tasks) },
    {
      label: "Accepted by you",
      value: t.successRate === null ? "None reviewed" : `${Math.round(t.successRate * 100)}%`,
      sub: `${t.accepted} kept, ${t.rejected} rejected, ${t.toReview} to review`,
    },
    {
      label: "Pass their check",
      value: t.checkPassRate === null ? "None finished" : `${Math.round(t.checkPassRate * 100)}%`,
      sub: `${t.done} finished, ${t.failed} failed`,
    },
    { label: "Usage", value: usd(t.costUsd), sub: "API-price estimate, not billed" },
    {
      label: "Per accepted task",
      value: t.costPerSuccess === null ? "None yet" : usd(t.costPerSuccess),
    },
    {
      label: "Tokens read",
      value: tokens(t.tokensIn),
      sub: `${tokens(t.tokensOut)} written`,
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex gap-1" role="tablist" aria-label="Time range">
        {RANGES.map((r) => (
          <Link
            key={r}
            href={`/metrics?days=${r}`}
            role="tab"
            aria-selected={r === days}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${r === days ? "bg-ink text-canvas" : "text-muted hover:bg-surface hover:text-ink"}`}
          >
            Last {r} days
          </Link>
        ))}
      </div>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-3 xl:grid-cols-6">
        {tiles.map((tile) => (
          <div key={tile.label} className="bg-surface p-4">
            <dt className="text-sm text-muted">{tile.label}</dt>
            <dd className="mt-1 text-[15px] font-semibold tabular-nums">{tile.value}</dd>
            {tile.sub && <dd className="text-xs text-muted">{tile.sub}</dd>}
          </div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="p-5">
          <h2 className="mb-1 text-[13px] font-semibold">Tasks per day</h2>
          <OutcomeChart days={m.days} />
        </Panel>
        <Panel className="p-5">
          <h2 className="mb-1 text-[13px] font-semibold">Spend per day</h2>
          <CostChart days={m.days} />
          <DayTable days={m.days} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Breakdown title="By agent" rows={m.byAgent} capitalize />
        <Breakdown title="By project" rows={m.byProject} />
        <Breakdown title="By account" rows={m.byAccount} />
      </div>
      <p className="text-xs text-faint">
        Accepted counts the work you kept, out of what you reviewed. Usage is what the runs would
        cost at API prices; on a subscription login you aren't charged per task. Codex reports
        tokens only, so its usage shows $0.
      </p>
    </div>
  );
}

function tokens(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

function Breakdown({
  title,
  rows,
  capitalize,
}: {
  title: string;
  rows: GroupMetrics[];
  capitalize?: boolean;
}) {
  return (
    <Panel className="p-5">
      <h2 className="mb-3 text-[13px] font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No tasks in this range.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th className="pb-2 font-medium">Name</th>
              <th className="pb-2 text-right font-medium">Tasks</th>
              <th className="pb-2 text-right font-medium">Accepted</th>
              <th className="pb-2 text-right font-medium">Check pass</th>
              <th className="pb-2 text-right font-medium">Avg rounds</th>
              <th className="pb-2 text-right font-medium">Usage</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className={`py-2 font-medium ${capitalize ? "capitalize" : ""}`}>{r.key}</td>
                <td className="py-2 text-right">{r.tasks}</td>
                <td className="py-2 text-right">
                  {r.accepted + r.rejected > 0
                    ? `${Math.round((r.accepted / (r.accepted + r.rejected)) * 100)}%`
                    : "–"}
                </td>
                <td className="py-2 text-right">
                  {r.done + r.failed > 0
                    ? `${Math.round((r.done / (r.done + r.failed)) * 100)}%`
                    : "–"}
                </td>
                <td className="py-2 text-right">{r.avgRounds.toFixed(1)}</td>
                <td className="py-2 text-right">{usd(r.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
