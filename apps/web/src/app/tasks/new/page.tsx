import { Suspense } from "react";
import { Meta, Panel } from "@/components/ui";
import { getProjects } from "@/lib/data";
import { NewTaskForm } from "./form";

export default function NewTaskPage({ searchParams }: PageProps<"/tasks/new">) {
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-4xl font-bold tracking-tight">New task</h1>
        <p className="text-muted">
          Say what you want done. The agent gets this plus the project memory.
        </p>
      </div>
      <Suspense fallback={<Meta>Loading projects…</Meta>}>
        <Projects searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Projects({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { project } = await searchParams;
  const projects = await getProjects();
  if (projects.length === 0) {
    return (
      <Panel className="space-y-2 p-6">
        <p className="font-semibold">Add a project first</p>
        <p className="text-sm text-muted">
          Run{" "}
          <code className="rounded bg-paper px-1.5 py-0.5">
            aos project add work my-app ~/code/my-app
          </code>{" "}
          in a terminal, then come back.
        </p>
      </Panel>
    );
  }
  return (
    <NewTaskForm
      projects={projects}
      initialProject={typeof project === "string" ? project : undefined}
    />
  );
}
