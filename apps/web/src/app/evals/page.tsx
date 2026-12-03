import { Suspense } from "react";
import { Meta, Panel } from "@/components/ui";
import { getEvals } from "@/lib/data";
import { ago, usd } from "@/lib/format";

export default function EvalsPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-4xl font-bold tracking-tight">Evals</h1>
        <p className="max-w-[65ch] text-muted">
          Real tasks with a fixed check, each run several times. A test only counts as passing when
          every run passes. Re-run them after changing memory, skills, agents or when a new model
          comes out.
        </p>
      </div>
      <Suspense fallback={<Meta>Loading evals…</Meta>}>
        <Evals />
      </Suspense>
    </div>
  );
}

async function Evals() {
  const { specs, history } = await getEvals();
  const latest = new Map<string, (typeof history)[number]>();
  for (const run of history) if (!latest.has(run.name)) latest.set(run.name, run);

  return (
    <div className="space-y-10">
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-xl font-semibold">Test tasks</h2>
          <p className="text-sm text-muted">
            Run all with{" "}
            <code className="rounded bg-surface px-1.5 py-0.5">npm run aos -- eval</code> (stop the
            worker first)
          </p>
        </div>
        {specs.length === 0 ? (
          <Panel className="space-y-2 p-6 text-sm">
            <p className="font-semibold">No evals yet</p>
            <p className="text-muted">
              Add a YAML file per task to <code>~/agentic-os/evals/</code> with name, domain,
              project, goal and check. Start with 5 to 8 tasks you actually do.
            </p>
          </Panel>
        ) : (
          <Panel>
            <ul className="divide-y divide-line">
              {specs.map((s) => {
                const run = latest.get(s.name);
                return (
                  <li
                    key={s.name}
                    className="grid gap-2 px-5 py-4 sm:grid-cols-[1fr_auto] sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{s.name}</p>
                      <p className="truncate text-sm text-muted">
                        {s.domain}/{s.project} with {s.agent}, {s.runs} runs, check{" "}
                        <code>{s.check}</code>
                      </p>
                    </div>
                    {run ? (
                      <span
                        className={`inline-flex items-center gap-1.5 text-sm font-medium ${run.allPassed ? "text-ok" : "text-fail"}`}
                      >
                        <span className="size-2 rounded-full bg-current" aria-hidden />
                        {run.allPassed ? "Passing" : "Failing"}: {run.passed} of {run.runs},{" "}
                        {ago(run.startedAt)}
                      </span>
                    ) : (
                      <span className="text-sm text-muted">Not run yet</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}
      </section>

      {history.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold">History</h2>
          <Panel className="overflow-x-auto p-5">
            <table className="w-full text-sm">
              <thead className="text-left text-muted">
                <tr>
                  <th className="pb-2 font-medium">Eval</th>
                  <th className="pb-2 font-medium">When</th>
                  <th className="pb-2 text-right font-medium">Passed</th>
                  <th className="pb-2 text-right font-medium">Result</th>
                  <th className="pb-2 text-right font-medium">Cost</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {history.map((r) => (
                  <tr key={`${r.name}-${r.startedAt}`} className="border-t border-line">
                    <td className="py-2 font-medium">{r.name}</td>
                    <td className="py-2 text-muted">{ago(r.startedAt)}</td>
                    <td className="py-2 text-right">
                      {r.passed} of {r.runs}
                    </td>
                    <td
                      className={`py-2 text-right font-medium ${r.allPassed ? "text-ok" : "text-fail"}`}
                    >
                      {r.allPassed ? "Pass" : "Fail"}
                    </td>
                    <td className="py-2 text-right">{usd(r.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </section>
      )}
    </div>
  );
}
