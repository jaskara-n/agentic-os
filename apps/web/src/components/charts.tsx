import type { DayMetrics } from "@aos/core/client";
import { usd } from "@/lib/format";

const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

function Bars({
  days,
  render,
}: {
  days: DayMetrics[];
  render: (d: DayMetrics) => React.ReactNode;
}) {
  return <div className="flex h-44 items-end gap-[2px]">{days.map(render)}</div>;
}

function Tooltip({ children }: { children: React.ReactNode }) {
  return (
    <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-xs text-paper shadow-lg group-hover:block group-focus:block">
      {children}
    </span>
  );
}

function Axis({ days }: { days: DayMetrics[] }) {
  const first = days[0];
  const last = days[days.length - 1];
  return (
    <div className="mt-2 flex justify-between border-t border-line pt-1.5 text-xs text-muted">
      <span>{first && shortDate(first.date)}</span>
      <span>{last && shortDate(last.date)}</span>
    </div>
  );
}

const OUTCOMES = [
  { key: "done", label: "Done", color: "bg-ok" },
  { key: "failed", label: "Failed", color: "bg-fail" },
  { key: "other", label: "Stopped or open", color: "bg-muted/40" },
] as const;

/** Tasks per day, stacked by outcome. Status colours always come with the legend labels. */
export function OutcomeChart({ days }: { days: DayMetrics[] }) {
  const max = Math.max(1, ...days.map((d) => d.done + d.failed + d.other));
  return (
    <figure>
      <ul className="mb-3 flex flex-wrap gap-4 text-sm text-muted">
        {OUTCOMES.map((o) => (
          <li key={o.key} className="flex items-center gap-1.5">
            <span className={`size-2.5 rounded-sm ${o.color}`} aria-hidden />
            {o.label}
          </li>
        ))}
      </ul>
      <Bars
        days={days}
        render={(d) => {
          const total = d.done + d.failed + d.other;
          return (
            <button
              type="button"
              key={d.date}
              className="group relative flex h-full flex-1 flex-col-reverse justify-start gap-[2px] focus:outline-none"
              aria-label={`${shortDate(d.date)}: ${d.done} done, ${d.failed} failed, ${d.other} other`}
            >
              {OUTCOMES.map((o) =>
                d[o.key] > 0 ? (
                  <span
                    key={o.key}
                    className={`w-full ${o.color} first:rounded-b-[4px] last:rounded-t-[4px]`}
                    style={{ height: `${(d[o.key] / max) * 100}%` }}
                  />
                ) : null,
              )}
              {total === 0 && <span className="h-px w-full bg-line" />}
              <Tooltip>
                {shortDate(d.date)}: {d.done} done, {d.failed} failed, {d.other} other
              </Tooltip>
            </button>
          );
        }}
      />
      <Axis days={days} />
    </figure>
  );
}

export function CostChart({ days }: { days: DayMetrics[] }) {
  const max = Math.max(0.01, ...days.map((d) => d.costUsd));
  return (
    <figure>
      <p className="mb-3 text-sm text-muted">Peak {usd(max)} per day</p>
      <Bars
        days={days}
        render={(d) => (
          <button
            type="button"
            key={d.date}
            className="group relative flex h-full flex-1 items-end focus:outline-none"
            aria-label={`${shortDate(d.date)}: ${usd(d.costUsd)}`}
          >
            <span
              className={`w-full rounded-t-[4px] ${d.costUsd > 0 ? "bg-live" : "h-px bg-line"}`}
              style={d.costUsd > 0 ? { height: `${(d.costUsd / max) * 100}%` } : undefined}
            />
            <Tooltip>
              {shortDate(d.date)}: {usd(d.costUsd)}
            </Tooltip>
          </button>
        )}
      />
      <Axis days={days} />
    </figure>
  );
}

export function DayTable({ days }: { days: DayMetrics[] }) {
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">
        Show as table
      </summary>
      <table className="mt-3 w-full text-sm">
        <thead className="text-left text-muted">
          <tr>
            <th className="py-1 font-medium">Day</th>
            <th className="py-1 text-right font-medium">Done</th>
            <th className="py-1 text-right font-medium">Failed</th>
            <th className="py-1 text-right font-medium">Other</th>
            <th className="py-1 text-right font-medium">Cost</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {days
            .filter((d) => d.done + d.failed + d.other > 0 || d.costUsd > 0)
            .map((d) => (
              <tr key={d.date} className="border-t border-line">
                <td className="py-1">{shortDate(d.date)}</td>
                <td className="py-1 text-right">{d.done}</td>
                <td className="py-1 text-right">{d.failed}</td>
                <td className="py-1 text-right">{d.other}</td>
                <td className="py-1 text-right">{usd(d.costUsd)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </details>
  );
}
