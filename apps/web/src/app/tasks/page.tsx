import type { Task } from "@aos/core/client";
import { Search } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { TaskRow } from "@/components/tasks";
import { Button, buttonLink, inputClass, Meta, PageHeader, Panel } from "@/components/ui";
import { getTasks } from "@/lib/data";

const VIEWS: { value: string; label: string; match: ((t: Task) => boolean) | null }[] = [
  // Stopped tasks are kept under their own tab, out of the way.
  { value: "", label: "All", match: (t) => t.status !== "cancelled" },
  {
    value: "needs-you",
    label: "Needs you",
    // A plan or reply to give, or finished work to accept or reject.
    match: (t) =>
      t.status === "awaiting_approval" || (t.status === "done" && t.kind === "build" && !t.review),
  },
  {
    value: "active",
    label: "Running",
    match: (t) => ["planning", "running", "checking"].includes(t.status),
  },
  { value: "queued", label: "Queued", match: (t) => t.status === "queued" },
  { value: "done", label: "Done", match: (t) => t.status === "done" },
  { value: "failed", label: "Failed", match: (t) => t.status === "failed" },
  { value: "stopped", label: "Stopped", match: (t) => t.status === "cancelled" },
];

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default function TasksPage({ searchParams }: PageProps<"/tasks">) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Tasks"
        description="Everything your agents have done, are doing, or are waiting to do."
        actions={
          <Link href="/tasks/new" className={buttonLink("primary")}>
            New task
          </Link>
        }
      />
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
      (!view?.match || view.match(t)) &&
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
      <div
        className="flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-xl border border-line bg-surface p-1"
        role="tablist"
        aria-label="Filter by status"
      >
        {VIEWS.map((v) => {
          const count = v.match ? all.filter(v.match).length : all.length;
          const active = v.value === (view?.value ?? "");
          return (
            <Link
              key={v.value}
              href={href({ view: v.value })}
              role="tab"
              aria-selected={active}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] font-medium transition ${active ? "bg-raised text-ink shadow-xs" : "text-muted hover:text-ink"}`}
            >
              {v.label}
              <span
                className={`tabular-nums text-xs ${v.value === "needs-you" && count > 0 ? "text-signal" : "text-faint"}`}
              >
                {count}
              </span>
            </Link>
          );
        })}
      </div>

      <form className="grid gap-2 sm:grid-cols-[1fr_14rem_10rem_auto]">
        {view?.value && <input type="hidden" name="view" value={view.value} />}
        <span className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint"
            aria-hidden
          />
          <input
            name="q"
            defaultValue={one(params.q)}
            placeholder="Search titles and goals"
            className={`${inputClass} pl-9`}
            aria-label="Search"
          />
        </span>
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
        <Button variant="secondary" type="submit" className="h-[38px]">
          Filter
        </Button>
      </form>

      {tasks.length === 0 ? (
        <Panel className="p-8 text-center text-[13px] text-muted">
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
