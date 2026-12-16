import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { cleanupWorktrees, RESUMED, runTask } from "./engine.ts";
import { loadProject } from "./memory/project.ts";
import type { Notifier } from "./notify/types.ts";
import type { Runners } from "./runners/types.ts";
import type { TaskStore } from "./tasks/store.ts";
import { ACTIVE, type Task } from "./tasks/types.ts";

/** The project's limit of build tasks at once (project.yaml `maxAgents`, default 1). */
export function agentsAllowed(task: Task): number {
  try {
    return loadProject(task.domain, task.project).maxAgents;
  } catch {
    return 1; // an unreadable project fails in the run itself, with a clear error
  }
}

export interface WorkerOptions {
  store: TaskStore;
  runners: Runners;
  notify: Notifier;
  concurrency?: number;
  pollMs?: number;
}

/** How often a worker records that it is alive (see `TaskStore.listWorkers`). */
const HEARTBEAT_MS = 5000;
/** How often to look for tasks a dead worker left behind. */
const RECOVER_MS = 30_000;
/** How often finished tasks' working copies are cleaned up. */
const CLEANUP_MS = 60 * 60_000;

/**
 * Tasks marked active that no live worker is running (their worker died) go back to the queue.
 * The worktree, branch, plan and progress notes are kept, so the next run continues from them;
 * only the interrupted round is repeated. A task interrupted twice fails instead, so a task that
 * crashes the worker can't loop forever. Does nothing while another worker is online, since the
 * tasks may be its. Returns how many were picked up again.
 */
export function resumeInterrupted(store: TaskStore, workerId: string, mine: Set<string>): number {
  if (store.listWorkers().some((w) => w.online && w.id !== workerId)) return 0;
  let resumed = 0;
  for (const task of store.list().filter((t) => ACTIVE.includes(t.status) && !mine.has(t.id))) {
    // Picked up before and cut off again with no work in between: something keeps crashing it.
    const history = store.events(task.id);
    const last = history.findLastIndex((e) => e.message === RESUMED);
    if (last >= 0 && !history.slice(last).some((e) => e.type === "agent")) {
      store.update(task.id, {
        status: "failed",
        error: "interrupted twice: worker stopped mid-task",
      });
      continue;
    }
    store.event(task.id, "log", RESUMED);
    store.update(task.id, {
      status: "queued",
      // The interrupted round never finished: it runs again.
      iterations: task.status === "planning" ? task.iterations : Math.max(0, task.iterations - 1),
    });
    resumed++;
  }
  return resumed;
}

/**
 * Claim queued tasks every `pollMs` and run up to `concurrency` at once, heartbeating every 5s.
 * The first SIGINT stops claiming and asks running tasks to stop; the second exits immediately.
 */
export async function startWorker({
  store,
  runners,
  notify,
  concurrency = 2,
  pollMs = 2000,
}: WorkerOptions) {
  const running = new Map<string, Promise<unknown>>();
  const id = randomUUID().slice(0, 8);
  const beat = () => store.heartbeat(id, hostname(), running.size);
  beat();
  const heartbeat = setInterval(beat, HEARTBEAT_MS);
  const recover = () => {
    const n = resumeInterrupted(store, id, new Set(running.keys()));
    if (n > 0) console.log(`Picked up ${n} interrupted task(s) again.`);
  };
  recover();
  const recovery = setInterval(recover, RECOVER_MS);
  const clean = () => {
    const n = cleanupWorktrees(store);
    if (n > 0) console.log(`Cleaned up ${n} finished task folder(s).`);
  };
  clean();
  const cleanup = setInterval(clean, CLEANUP_MS);
  let stopping = false;
  process.on("SIGINT", () => {
    if (stopping) {
      store.removeWorker(id);
      process.exit(130);
    }
    stopping = true;
    console.log(`Stopping ${running.size} task(s)... (Ctrl-C again to quit now)`);
    for (const id of running.keys()) store.requestStop(id);
  });

  console.log(`Worker started (concurrency ${concurrency}).`);
  while (!stopping) {
    while (running.size < concurrency) {
      const task = store.claimNext(agentsAllowed);
      if (!task) break;
      console.log(`[${task.id}] started: ${task.title}`);
      const run = runTask(store, task, runners, notify, { pollMs })
        .then((t) => console.log(`[${t.id}] ${t.status}${t.error ? `: ${t.error}` : ""}`))
        .finally(() => running.delete(task.id));
      running.set(task.id, run);
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  await Promise.allSettled(running.values());
  clearInterval(heartbeat);
  clearInterval(cleanup);
  clearInterval(recovery);
  store.removeWorker(id);
}
