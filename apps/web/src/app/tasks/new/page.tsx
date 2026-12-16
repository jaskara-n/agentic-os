import { Suspense } from "react";
import { Meta, PageHeader, Panel } from "@/components/ui";
import { getAccounts, getProjects } from "@/lib/data";
import { NewTaskForm } from "./form";

export default function NewTaskPage({ searchParams }: PageProps<"/tasks/new">) {
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <PageHeader
        title="New task"
        description="Say what you want done. The agent gets this plus the project memory."
      />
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
  const { project, kind } = await searchParams;
  const [projects, accounts] = await Promise.all([getProjects(), getAccounts()]);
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
      accounts={accounts}
      initialProject={typeof project === "string" ? project : undefined}
      initialKind={kind === "chat" || kind === "interview" || kind === "design" ? kind : undefined}
    />
  );
}
