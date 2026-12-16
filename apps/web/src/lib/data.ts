import "server-only";
import {
  type Agent,
  alwaysChecks,
  evalHistory,
  getMetrics,
  listAccounts,
  listDomains,
  listMcpServers,
  listMemoryFiles,
  listProjects,
  listSkills,
  liveUsage,
  loadEvals,
  loadPolicy,
  loadProject,
  previewContext,
  type ResolvedAccount,
  type ResolvedBrowser,
  resolveAccount,
  resolveBrowser,
  stepProgress,
  systemStatus,
  TaskStore,
} from "@aos/core";
import { connection } from "next/server";

// One store per server process; SQLite (WAL) is shared with the CLI and worker.
const globalForStore = globalThis as unknown as { aosStore?: TaskStore };
globalForStore.aosStore ??= new TaskStore();
export const store = globalForStore.aosStore;

export async function getTasks() {
  await connection();
  return store.list();
}

export async function getTask(id: string) {
  await connection();
  const task = store.get(id);
  return task
    ? {
        task,
        events: store.events(id),
        messages: store.messages(id),
        waitingOn: task.status === "queued" ? store.waitingOn(task) : [],
        // Read from Claude's session logs on disk: no tokens spent.
        live: liveUsage(task),
        progress: stepProgress(task),
      }
    : undefined;
}

export interface ProjectRef {
  domain: string;
  project: string;
  /** Account each agent uses when the task doesn't pick one, and which setting chose it. */
  defaultAccounts: Record<Agent, ResolvedAccount>;
  /** Browser checking when the task doesn't pick one (as Claude would get it). */
  defaultBrowser: ResolvedBrowser;
  /** What every task here must prove (area + project "always" lists). */
  always: string[];
  /** The project's default agent. */
  agent: Agent;
}

export async function getProjects(): Promise<ProjectRef[]> {
  await connection();
  return listDomains().flatMap((domain) =>
    listProjects(domain).map((project) => {
      const resolve = (agent: Agent): ResolvedAccount => {
        try {
          return resolveAccount({ domain, project, agent });
        } catch {
          return { name: "main", from: "default" };
        }
      };
      let defaultBrowser: ResolvedBrowser = { browser: "none", from: "default" };
      try {
        defaultBrowser = resolveBrowser({ domain, project, agent: "claude" });
      } catch {}
      let always: string[] = [];
      try {
        always = alwaysChecks(domain, project);
      } catch {}
      let agent: Agent = "claude";
      try {
        agent = loadProject(domain, project).agent;
      } catch {}
      return {
        domain,
        project,
        defaultAccounts: { claude: resolve("claude"), codex: resolve("codex") },
        defaultBrowser,
        always,
        agent,
      };
    }),
  );
}

export async function getAccounts(): Promise<Record<Agent, string[]>> {
  await connection();
  return { claude: listAccounts("claude"), codex: listAccounts("codex") };
}

/** Projects with their settings; a broken project.yaml is reported instead of crashing the page. */
export async function getProjectDetails() {
  const refs = await getProjects();
  return refs.map((ref) => {
    try {
      return { ...ref, config: loadProject(ref.domain, ref.project), error: null };
    } catch (e) {
      return { ...ref, config: null, error: (e as Error).message };
    }
  });
}

export async function getMemoryFiles() {
  await connection();
  return listMemoryFiles();
}

export async function getMetricsData(days: number) {
  await connection();
  return getMetrics(store, days);
}

export async function getTools() {
  await connection();
  return { skills: listSkills(), servers: listMcpServers(), domains: listDomains() };
}

export async function getPreview(domain: string, project: string) {
  await connection();
  return previewContext(domain, project);
}

export async function getStatus() {
  await connection();
  return systemStatus(store);
}

export async function getEvals() {
  await connection();
  return { specs: loadEvals(), history: evalHistory(store) };
}

export async function getMemoryInbox() {
  await connection();
  const projects = listDomains().flatMap((domain) =>
    listProjects(domain).map((project) => ({
      domain,
      project,
      autoSave: loadPolicy(domain, project).autoSave,
    })),
  );
  const pending = store.proposals("pending");
  const taskTitles = Object.fromEntries(
    [...new Set(pending.map((p) => p.taskId))].map((id) => [id, store.get(id)?.title ?? id]),
  );
  return {
    pending,
    taskTitles,
    // What you saved and what agents saved on their own, newest first.
    saved: [...store.proposals("approved", 8), ...store.proposals("auto", 8)]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
      .slice(0, 8),
    projects,
  };
}

export interface ShellData {
  needsYou: number;
  running: number;
  memoryPending: number;
  workerOnline: boolean;
  recent: { id: string; title: string; status: string }[];
}

/** Counts for the sidebar badges and tasks for the ⌘K menu. */
export async function getShell(): Promise<ShellData> {
  await connection();
  const tasks = store.list();
  return {
    needsYou: tasks.filter(
      (t) =>
        t.status === "awaiting_approval" ||
        (t.status === "done" && !t.review && t.kind === "build"),
    ).length,
    running: tasks.filter((t) => ["planning", "running", "checking"].includes(t.status)).length,
    memoryPending: store.proposals("pending").length,
    workerOnline: store.listWorkers().some((w) => w.online),
    recent: tasks.slice(0, 30).map((t) => ({ id: t.id, title: t.title, status: t.status })),
  };
}

/** The latest thing each task's agent said or did, for live rows. */
export function latestActivity(taskId: string): string | null {
  const events = store.events(taskId);
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e && (e.type === "agent" || e.type === "check" || e.type === "log")) return e.message;
  }
  return null;
}
