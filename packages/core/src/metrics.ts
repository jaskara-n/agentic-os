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
  accepted: number;
  rejected: number;
  costUsd: number;
  avgRounds: number;
}

export interface Metrics {
  days: DayMetrics[];
  byAgent: GroupMetrics[];
  byProject: GroupMetrics[];
  byAccount: GroupMetrics[];
  totals: {
    tasks: number;
    /** The agent said it was done (and the check passed, if there was one). */
    done: number;
    failed: number;
    accepted: number;
    rejected: number;
    /** Done, waiting for your verdict. */
    toReview: number;
    /** accepted / (accepted + rejected): the work you kept. null until you review something. */
    successRate: number | null;
    /** done / (done + failed): how often agents finish and pass their check. */
    checkPassRate: number | null;
    costUsd: number;
    tokensIn: number;
    tokensOut: number;
    /** Cost per accepted task; null when nothing was accepted. */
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
         SUM(review = 'accepted') AS acc, SUM(review = 'rejected') AS rej,
         SUM(cost_usd) AS cost, AVG(iterations) AS rounds
       FROM tasks WHERE created_at >= ? GROUP BY k ORDER BY cost DESC, n DESC`).map((r) => ({
      key: String(r.k),
      tasks: num(r.n),
      done: num(r.done),
      failed: num(r.failed),
      accepted: num(r.acc),
      rejected: num(r.rej),
      costUsd: num(r.cost),
      avgRounds: num(r.rounds),
    }));

  const t =
    q(`SELECT COUNT(*) AS n, SUM(status = 'done') AS done, SUM(status = 'failed') AS failed,
         SUM(review = 'accepted') AS acc, SUM(review = 'rejected') AS rej,
         SUM(status = 'done' AND review IS NULL) AS todo, SUM(cost_usd) AS cost, SUM(tokens_in) AS tin, SUM(tokens_out) AS tout
       FROM tasks WHERE created_at >= ?`)[0] ?? {};
  const done = num(t.done);
  const failed = num(t.failed);
  const accepted = num(t.acc);
  const rejected = num(t.rej);
  const costUsd = num(t.cost);
  return {
    days: dayList,
    byAgent: group("agent"),
    byProject: group("domain || '/' || project"),
    byAccount: group("agent || ' · ' || COALESCE(account, 'main')"),
    totals: {
      tasks: num(t.n),
      done,
      failed,
      accepted,
      rejected,
      toReview: num(t.todo),
      successRate: accepted + rejected > 0 ? accepted / (accepted + rejected) : null,
      checkPassRate: done + failed > 0 ? done / (done + failed) : null,
      costUsd,
      tokensIn: num(t.tin),
      tokensOut: num(t.tout),
      costPerSuccess: accepted > 0 ? costUsd / accepted : null,
    },
  };
}
