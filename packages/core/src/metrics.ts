import type { TaskStore } from "./tasks/store.ts";

export interface DayMetrics {
  date: string; // YYYY-MM-DD
  done: number;
  failed: number;
  other: number; // cancelled or still open
  costUsd: number;
}

export interface GroupMetrics {
  key: string;
  tasks: number;
  done: number;
  failed: number;
  costUsd: number;
  avgRounds: number;
}

export interface Metrics {
  days: DayMetrics[];
  byAgent: GroupMetrics[];
  byProject: GroupMetrics[];
  totals: {
    tasks: number;
    done: number;
    failed: number;
    /** done / (done + failed); null when nothing has finished. */
    successRate: number | null;
    costUsd: number;
    tokensIn: number;
    tokensOut: number;
    /** Cost per successful task; null when nothing succeeded. */
    costPerSuccess: number | null;
  };
}

type Row = Record<string, number | string | null>;
const num = (v: unknown) => Number(v ?? 0);

/** Aggregates over tasks created in the last `days` days (UTC). */
export function getMetrics(store: TaskStore, days = 30): Metrics {
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const q = (sql: string) => store.db.prepare(sql).all(since) as Row[];

  const daily = new Map(
    q(`SELECT substr(created_at, 1, 10) AS d,
         SUM(status = 'done') AS done, SUM(status = 'failed') AS failed,
         SUM(status NOT IN ('done', 'failed')) AS other, SUM(cost_usd) AS cost
       FROM tasks WHERE created_at >= ? GROUP BY d`).map((r) => [String(r.d), r]),
  );
  const dayList: DayMetrics[] = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(Date.parse(since) + i * 86_400_000).toISOString().slice(0, 10);
    const r = daily.get(date);
    dayList.push({
      date,
      done: num(r?.done),
      failed: num(r?.failed),
      other: num(r?.other),
      costUsd: num(r?.cost),
    });
  }

  const group = (col: string): GroupMetrics[] =>
    q(`SELECT ${col} AS k, COUNT(*) AS n, SUM(status = 'done') AS done, SUM(status = 'failed') AS failed,
         SUM(cost_usd) AS cost, AVG(iterations) AS rounds
       FROM tasks WHERE created_at >= ? GROUP BY k ORDER BY cost DESC, n DESC`).map((r) => ({
      key: String(r.k),
      tasks: num(r.n),
      done: num(r.done),
      failed: num(r.failed),
      costUsd: num(r.cost),
      avgRounds: num(r.rounds),
    }));

  const t =
    q(`SELECT COUNT(*) AS n, SUM(status = 'done') AS done, SUM(status = 'failed') AS failed,
         SUM(cost_usd) AS cost, SUM(tokens_in) AS tin, SUM(tokens_out) AS tout
       FROM tasks WHERE created_at >= ?`)[0] ?? {};
  const done = num(t.done);
  const failed = num(t.failed);
  const costUsd = num(t.cost);
  return {
    days: dayList,
    byAgent: group("agent"),
    byProject: group("domain || '/' || project"),
    totals: {
      tasks: num(t.n),
      done,
      failed,
      successRate: done + failed > 0 ? done / (done + failed) : null,
      costUsd,
      tokensIn: num(t.tin),
      tokensOut: num(t.tout),
      costPerSuccess: done > 0 ? costUsd / done : null,
    },
  };
}
