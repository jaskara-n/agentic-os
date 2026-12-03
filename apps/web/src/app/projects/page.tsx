import { getMetrics } from "@aos/core";
import Link from "next/link";
import { Suspense } from "react";
import { Meta, Panel } from "@/components/ui";
import { getProjectDetails, store } from "@/lib/data";
import { usd } from "@/lib/format";

export default function ProjectsPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-4xl font-bold tracking-tight">Projects</h1>
        <p className="max-w-[65ch] text-muted">
          Each project points at a code repo and has its own memory. Projects live inside an area,
          work or personal, and never see each other.
        </p>
      </div>
      <Suspense fallback={<Meta>Loading projects…</Meta>}>
        <ProjectList />
      </Suspense>
    </div>
  );
}

async function ProjectList() {
  const projects = await getProjectDetails();
  const stats = new Map(getMetrics(store, 30).byProject.map((p) => [p.key, p]));
  const domains = [...new Set(projects.map((p) => p.domain))];

  if (projects.length === 0) {
    return (
      <Panel className="space-y-2 p-6">
        <p className="font-semibold">No projects yet</p>
        <p className="text-sm text-muted">
          Run{" "}
          <code className="rounded bg-paper px-1.5 py-0.5">
            npm run aos -- project add work my-app ~/code/my-app
          </code>
        </p>
      </Panel>
    );
  }

  return (
    <div className="space-y-10">
      {domains.map((domain) => (
        <section key={domain} className="space-y-3">
          <h2 className="font-display text-xl font-semibold capitalize">{domain}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {projects
              .filter((p) => p.domain === domain)
              .map((p) => {
                const s = stats.get(`${p.domain}/${p.project}`);
                const base = `domains/${p.domain}/projects/${p.project}`;
                return (
                  <Panel key={p.project} className="flex flex-col gap-4 p-5">
                    <div>
                      <h3 className="font-display text-lg font-semibold">{p.project}</h3>
                      {p.config ? (
                        <p className="truncate text-sm text-muted" title={p.config.repo}>
                          {p.config.repo}
                        </p>
                      ) : (
                        <p className="text-sm text-fail">{p.error}</p>
                      )}
                    </div>
                    {p.config && (
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                        <dt className="text-muted">Default agent</dt>
                        <dd className="capitalize">{p.config.agent}</dd>
                        <dt className="text-muted">Done check</dt>
                        <dd className="truncate">
                          {p.config.check ? <code>{p.config.check}</code> : "None"}
                        </dd>
                        <dt className="text-muted">Last 30 days</dt>
                        <dd>
                          {s
                            ? `${s.done} done, ${s.failed} failed, ${usd(s.costUsd)}`
                            : "No tasks yet"}
                        </dd>
                      </dl>
                    )}
                    <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-sm font-semibold">
                      <Link
                        href={`/tasks/new?project=${p.domain}/${p.project}`}
                        className="text-ink hover:underline"
                      >
                        New task
                      </Link>
                      <Link
                        href={`/scopes?project=${p.domain}/${p.project}`}
                        className="text-muted hover:text-ink"
                      >
                        What agents see
                      </Link>
                      <Link
                        href={`/memory?file=${encodeURIComponent(`${base}/index.md`)}`}
                        className="text-muted hover:text-ink"
                      >
                        Memory
                      </Link>
                      <Link
                        href={`/memory?file=${encodeURIComponent(`${base}/project.yaml`)}`}
                        className="text-muted hover:text-ink"
                      >
                        Settings
                      </Link>
                    </div>
                  </Panel>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}
