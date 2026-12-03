import { listProjects } from "@aos/core";
import Link from "next/link";
import { Suspense } from "react";
import { Button, Meta, Panel } from "@/components/ui";
import { deleteMcpServer } from "@/lib/actions";
import { getTools } from "@/lib/data";
import { AddServerForm } from "./add-server";

export default function ToolsPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-4xl font-bold tracking-tight">Tools and skills</h1>
        <p className="max-w-[65ch] text-muted">
          Connect a tool once at the level that needs it: everything, one area, or one project.
          Tasks below that level inherit it. Tool details load only when an agent uses them, so
          connecting more costs little.
        </p>
      </div>
      <Suspense fallback={<Meta>Loading tools…</Meta>}>
        <Tools />
      </Suspense>
    </div>
  );
}

function scopeLabel(scope: string) {
  if (scope === "core") return "Everything";
  const [domain, project] = scope.split("/");
  return project ? `${project} (${domain})` : `All ${domain} tasks`;
}

async function Tools() {
  const { skills, servers, domains } = await getTools();
  const scopes = [
    "core",
    ...domains.flatMap((d) => [d, ...listProjects(d).map((p) => `${d}/${p}`)]),
  ];

  return (
    <div className="space-y-10">
      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Connected tools (MCP)</h2>
        {servers.length === 0 ? (
          <p className="text-sm text-muted">No tools connected yet.</p>
        ) : (
          <Panel>
            <ul className="divide-y divide-line">
              {servers.map((s) => (
                <li
                  key={`${s.scope}:${s.name}`}
                  className="flex flex-wrap items-center gap-4 px-5 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{s.name}</p>
                    <p className="truncate font-mono text-xs text-muted">
                      {"url" in s.config
                        ? String(s.config.url)
                        : [s.config.command, ...((s.config.args as string[]) ?? [])].join(" ")}
                    </p>
                  </div>
                  <span className="text-sm text-muted">{scopeLabel(s.scope)}</span>
                  <form action={deleteMcpServer.bind(null, s.scope, s.name)}>
                    <Button variant="danger">Remove</Button>
                  </form>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        <AddServerForm scopes={scopes.map((s) => ({ value: s, label: scopeLabel(s) }))} />
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Skills</h2>
        <p className="max-w-[65ch] text-sm text-muted">
          A skill is a folder with a SKILL.md: instructions an agent loads only when the task needs
          them. Add one by creating{" "}
          <code className="rounded bg-surface px-1">skills/&lt;name&gt;/SKILL.md</code> in any
          scope.
        </p>
        {skills.length === 0 ? (
          <p className="text-sm text-muted">No skills yet.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {skills.map((s) => (
              <Link
                key={`${s.scope}:${s.name}`}
                href={`/memory?file=${encodeURIComponent(s.path)}`}
              >
                <Panel className="h-full p-4 transition hover:border-muted">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-semibold">{s.name}</p>
                    <span className="text-xs text-muted">{scopeLabel(s.scope)}</span>
                  </div>
                  <p className="mt-1 text-sm text-muted">{s.description}</p>
                </Panel>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
