import type { Status } from "@aos/core/client";
import Link from "next/link";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { TaskRow } from "@/components/tasks";
import { inputClass, Meta, Panel } from "@/components/ui";
import { getTasks } from "@/lib/data";

const VIEWS: { value: string; label: string; statuses: Status[] | null }[] = [
  { value: "", label: "All", statuses: null },
  { value: "needs-you", label: "Needs you", statuses: ["awaiting_approval"] },
  { value: "active", label: "Running", statuses: ["planning", "running", "checking"] },
  { value: "queued", label: "Queued", statuses: ["queued"] },
  { value: "done", label: "Done", statuses: ["done"] },
  { value: "failed", label: "Failed", statuses: ["failed"] },
  { value: "stopped", label: "Stopped", statuses: ["cancelled"] },
];

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default function TasksPage({ searchParams }: PageProps<"/tasks">) {
  return (
    <div className="space-y-8">
      <h1 className="font-display text-4xl font-bold tracking-tight">Tasks</h1>
      <Suspense fallback={<Meta>Loading tasks…</Meta>}>
        <TaskList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function TaskList({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const view = VIEWS.find((v) => v.value === one(params.view)) ?? VIEWS[0];
  const q = one(params.q).toLowerCase();
  const project = one(params.project);
  const agent = one(params.agent);
  const all = await getTasks();
  const projects = [...new Set(all.map((t) => `${t.domain}/${t.project}`))].sort();

  const tasks = all.filter(
    (t) =>
      (!view?.statuses || view.statuses.includes(t.status)) &&
      (!project || `${t.domain}/${t.project}` === project) &&
      (!agent || t.agent === agent) &&
      (!q || `${t.title} ${t.goal}`.toLowerCase().includes(q)),
  );

  const href = (patch: Params) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, ...patch }))
      if (typeof v === "string" && v) next.set(k, v);
    const s = next.toString();
    return s ? `/tasks?${s}` : "/tasks";
  };

  return (
    <div className="space-y-5">
      <AutoRefresh ms={4000} />
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter by status">
        {VIEWS.map((v) => {
          const count = v.statuses
            ? all.filter((t) => v.statuses?.includes(t.status)).length
            : all.length;
          const active = v.value === (view?.value ?? "");
          return (
            <Link
              key={v.value}
              href={href({ view: v.value })}
              role="tab"
              aria-selected={active}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${active ? "bg-ink text-paper" : "text-muted hover:bg-surface hover:text-ink"}`}
            >
              {v.label} <span className="opacity-60">{count}</span>
            </Link>
          );
        })}
      </div>

      <form className="grid gap-2 sm:grid-cols-[1fr_14rem_10rem_auto]">
        {view?.value && <input type="hidden" name="view" value={view.value} />}
        <input
          name="q"
          defaultValue={one(params.q)}
          placeholder="Search titles and goals"
          className={inputClass}
          aria-label="Search"
        />
        <select name="project" defaultValue={project} className={inputClass} aria-label="Project">
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select name="agent" defaultValue={agent} className={inputClass} aria-label="Agent">
          <option value="">All agents</option>
          <option value="claude">Claude</option>
          <option value="codex">Codex</option>
        </select>
        <button
          type="submit"
          className="rounded-lg border border-line bg-surface px-4 text-sm font-semibold hover:border-muted"
        >
          Filter
        </button>
      </form>

      {tasks.length === 0 ? (
        <Panel className="p-6 text-sm text-muted">
          No tasks match.{" "}
          <Link href="/tasks" className="font-semibold text-ink underline">
            Clear filters
          </Link>
        </Panel>
      ) : (
        <Panel>
          <ul className="divide-y divide-line">
            {tasks.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
