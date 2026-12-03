import "server-only";
import {
  evalHistory,
  getMetrics,
  listDomains,
  listMcpServers,
  listMemoryFiles,
  listProjects,
  listSkills,
  loadEvals,
  loadProject,
  previewContext,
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
  return task ? { task, events: store.events(id) } : undefined;
}

export interface ProjectRef {
  domain: string;
  project: string;
}

export async function getProjects(): Promise<ProjectRef[]> {
  await connection();
  return listDomains().flatMap((domain) =>
    listProjects(domain).map((project) => ({ domain, project })),
  );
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
