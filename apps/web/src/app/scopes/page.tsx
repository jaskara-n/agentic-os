import type { ScopeLayer } from "@aos/core";
import { ALWAYS_LOADED_MAX } from "@aos/core/client";
import Link from "next/link";
import { Suspense } from "react";
import { Meta, Panel } from "@/components/ui";
import { getPreview, getProjects } from "@/lib/data";

const LEVELS: Record<ScopeLayer["level"], { title: string; about: string }> = {
  core: { title: "Core rules", about: "Rules for every agent, work and personal" },
  you: { title: "You", about: "Your style and habits. Preferences only, no facts" },
  domain: { title: "Area", about: "Work or personal. Own logins, tools and plugins" },
  shared: { title: "Shared", about: "Context several projects in this area use" },
  project: { title: "Project map", about: "Short index of the project, loaded every turn" },
  area: { title: "Folder rules", about: "Rules that apply only when matching files are touched" },
};

const LOADING: Record<ScopeLayer["loading"], { label: string; tone: string }> = {
  always: { label: "Always loaded", tone: "bg-live/15 text-live" },
  "on-demand": { label: "When needed", tone: "bg-line text-muted" },
  "by-path": { label: "By file path", tone: "bg-signal/20 text-ink" },
};

export default function ScopesPage({ searchParams }: PageProps<"/scopes">) {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-4xl font-bold tracking-tight">Scopes</h1>
        <p className="max-w-[65ch] text-muted">
          Memory, skills and tools stack from broad to narrow. For guidance the narrower layer wins;
          for safety the stricter rule wins. Pick a project to see exactly what its agents get.
        </p>
      </div>
      <Suspense fallback={<Meta>Loading scopes…</Meta>}>
        <ScopeView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ScopeView({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const projects = await getProjects();
  const { project: param } = await searchParams;
  if (projects.length === 0) return <Meta>Add a project to see its scopes.</Meta>;
  const selected = projects.find((p) => `${p.domain}/${p.project}` === param) ??
    projects[0] ?? { domain: "", project: "" };
  const preview = await getPreview(selected.domain, selected.project);
  const pct = Math.min(100, (preview.alwaysLoadedLines / ALWAYS_LOADED_MAX) * 100);
  const over = preview.alwaysLoadedLines > ALWAYS_LOADED_MAX;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Project">
        {projects.map((p) => {
          const key = `${p.domain}/${p.project}`;
          const active = key === `${selected.domain}/${selected.project}`;
          return (
            <Link
              key={key}
              href={`/scopes?project=${key}`}
              role="tab"
              aria-selected={active}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${active ? "bg-ink text-paper" : "text-muted hover:bg-surface hover:text-ink"}`}
            >
              {p.project} <span className="opacity-60">{p.domain}</span>
            </Link>
          );
        })}
      </div>

      <Panel className="space-y-3 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">Loaded on every turn</h2>
          <p className={`text-sm tabular-nums ${over ? "font-semibold text-fail" : "text-muted"}`}>
            {preview.alwaysLoadedLines} of {ALWAYS_LOADED_MAX} lines
          </p>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-line"
          role="img"
          aria-label={`${Math.round(pct)}% of the always-loaded budget`}
        >
          <div
            className={`h-full rounded-full ${over ? "bg-fail" : "bg-live"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="text-sm text-muted">
          Always-loaded text costs tokens on every turn, so it stays small. Everything else is read
          only when the agent needs it.
        </p>
        <details>
          <summary className="cursor-pointer text-sm font-semibold">Show the exact text</summary>
          <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-paper p-4 text-xs leading-relaxed">
            {preview.alwaysLoadedText || "Nothing yet."}
          </pre>
        </details>
      </Panel>

      <ol className="relative space-y-3 border-l-2 border-line pl-6">
        {preview.layers.map((layer, i) => {
          const meta =
            layer.level === "project" && layer.loading === "on-demand"
              ? {
                  title: "Project library",
                  about: "Wiki, decisions, boot steps and notes, read when needed",
                }
              : LEVELS[layer.level];
          const showScope = layer.level !== "core" && layer.level !== "you";
          const loading = LOADING[layer.loading];
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a level can appear twice; order is fixed
            <li key={`${layer.level}-${i}`} className="relative">
              <span
                className="absolute -left-[31px] top-5 size-3 rounded-full border-2 border-paper bg-ink"
                aria-hidden
              />
              <Panel className="p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold">
                      {meta.title}{" "}
                      {showScope && (
                        <span className="font-sans text-sm font-normal text-muted">
                          {layer.scope}
                        </span>
                      )}
                    </h3>
                    <p className="text-sm text-muted">{meta.about}</p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${loading.tone}`}
                  >
                    {loading.label}
                  </span>
                </div>
                {layer.files.length > 0 ? (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {layer.files.map((f) => (
                      <li key={f.path}>
                        <Link
                          href={`/memory?file=${encodeURIComponent(f.path)}`}
                          className="inline-flex gap-2 rounded-md border border-line px-2 py-1 text-sm hover:border-muted"
                        >
                          {f.path.split("/").slice(-2).join("/")}
                          <span className="tabular-nums text-muted">{f.lines}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-muted/80">Nothing here yet.</p>
                )}
              </Panel>
            </li>
          );
        })}
        <li className="relative">
          <span
            className="absolute -left-[31px] top-5 size-3 rounded-full border-2 border-paper bg-signal"
            aria-hidden
          />
          <Panel className="p-4">
            <h3 className="font-display font-semibold">Task</h3>
            <p className="text-sm text-muted">
              The goal, done check, plan and progress notes for one run. Thrown away after.
            </p>
          </Panel>
        </li>
      </ol>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="p-5">
          <h2 className="font-display text-lg font-semibold">Skills available</h2>
          {preview.skills.length === 0 ? (
            <p className="mt-1 text-sm text-muted">
              No skills yet. Add a folder with a SKILL.md under any scope.
            </p>
          ) : (
            <ul className="mt-2 space-y-2 text-sm">
              {preview.skills.map((s) => (
                <li key={`${s.scope}:${s.name}`}>
                  <span className="font-medium">{s.name}</span>{" "}
                  <span className="text-muted">from {s.scope}</span>
                  <p className="text-muted">{s.description}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel className="p-5">
          <h2 className="font-display text-lg font-semibold">Tools connected</h2>
          {preview.mcpServers.length === 0 ? (
            <p className="mt-1 text-sm text-muted">
              No tools connected. Add them on the Tools page.
            </p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm">
              {preview.mcpServers.map((s) => (
                <li key={`${s.scope}:${s.name}`}>
                  <span className="font-medium">{s.name}</span>{" "}
                  <span className="text-muted">from {s.scope}</span>
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/tools"
            className="mt-3 inline-block text-sm font-semibold text-muted hover:text-ink"
          >
            Manage tools
          </Link>
        </Panel>
      </div>
    </div>
  );
}
