import { getMetrics, listDomains } from "@aos/core";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ModelSelect } from "@/components/model-select";
import { Meta, PageHeader, Panel } from "@/components/ui";
import { setProjectModels } from "@/lib/actions";
import { getProjectDetails, store } from "@/lib/data";
import { usd } from "@/lib/format";
import { AddProjectForm } from "./add-form";
import { AgentsAtOnce } from "./agents-at-once";

export default function ProjectsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Each project points at a code repo and has its own memory. Projects live inside an area, work or personal, and never see each other."
      />
      <details className="group">
        <summary className="w-fit cursor-pointer text-sm font-semibold">Add a project</summary>
        <div className="mt-3">
          <Suspense fallback={<Meta>Loading areas…</Meta>}>
            <AddProject />
          </Suspense>
        </div>
      </details>
      <Suspense fallback={<Meta>Loading projects…</Meta>}>
        <ProjectList />
      </Suspense>
    </div>
  );
}

async function AddProject() {
  await connection();
  return <AddProjectForm domains={listDomains()} />;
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
          Use <span className="font-medium">Add a project</span> above.
        </p>
      </Panel>
    );
  }

  return (
    <div className="space-y-10">
      {domains.map((domain) => (
        <section key={domain} className="space-y-3">
          <h2 className="text-[15px] font-semibold capitalize">{domain}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {projects
              .filter((p) => p.domain === domain)
              .map((p) => {
                const s = stats.get(`${p.domain}/${p.project}`);
                const base = `domains/${p.domain}/projects/${p.project}`;
                return (
                  <Panel key={p.project} className="flex flex-col gap-4 p-5">
                    <div>
                      <h3 className="text-[13px] font-semibold">{p.project}</h3>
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
                        <dt
                          className="text-muted"
                          title="Websites agents may reach. Everything else is blocked."
                        >
                          Internet
                        </dt>
                        <dd className="text-[13px]">
                          {p.config.network.length > 0 ? p.config.network.join(", ") : "Offline"}
                        </dd>
                        <dt
                          className="text-muted"
                          title="Build tasks that may run at the same time"
                        >
                          Agents at once
                        </dt>
                        <dd>
                          <AgentsAtOnce
                            domain={p.domain}
                            project={p.project}
                            value={p.config.maxAgents}
                          />
                        </dd>
                        <dt
                          className="text-muted"
                          title="The model each task's lead agent uses, unless the task picks one"
                        >
                          Model
                        </dt>
                        <dd>
                          <ModelSelect
                            action={setProjectModels.bind(null, p.domain, p.project, "model")}
                            value={p.config.model}
                            label={`Model for ${p.project}`}
                          />
                        </dd>
                        <dt
                          className="text-muted"
                          title="The model for helpers (subagents): research, reviews, side jobs"
                        >
                          Helpers
                        </dt>
                        <dd>
                          <ModelSelect
                            action={setProjectModels.bind(null, p.domain, p.project, "helperModel")}
                            value={p.config.helperModel}
                            label={`Helper model for ${p.project}`}
                          />
                        </dd>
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
                        href={`/tasks/new?project=${p.domain}/${p.project}&kind=chat`}
                        className="text-ink hover:underline"
                      >
                        Chat
                      </Link>
                      <Link
                        href={`/scopes?project=${p.domain}/${p.project}`}
                        className="text-muted hover:text-ink"
                      >
                        What agents see
                      </Link>
                      <Link
                        href={`/memory?file=${encodeURIComponent(`${base}/index.md`)}#file`}
                        className="text-muted hover:text-ink"
                      >
                        Memory
                      </Link>
                      <Link
                        href={`/memory?file=${encodeURIComponent(`${base}/project.yaml`)}#file`}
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
