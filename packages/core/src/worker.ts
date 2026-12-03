import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { runTask } from "./engine.ts";
import type { Notifier } from "./notify/types.ts";
import type { Runners } from "./runners/types.ts";
import type { TaskStore } from "./tasks/store.ts";
import { ACTIVE } from "./tasks/types.ts";

export interface WorkerOptions {
  store: TaskStore;
  runners: Runners;
  notify: Notifier;
  concurrency?: number;
  pollMs?: number;
}

/** How often a worker records that it is alive (see `TaskStore.listWorkers`). */
const HEARTBEAT_MS = 5000;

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
  // A previous worker died mid-task: those tasks have no owner any more.
  for (const task of store.list().filter((t) => ACTIVE.includes(t.status))) {
    store.update(task.id, { status: "failed", error: "interrupted: worker restarted" });
  }

  const running = new Map<string, Promise<unknown>>();
  const id = randomUUID().slice(0, 8);
  const beat = () => store.heartbeat(id, hostname(), running.size);
  beat();
  const heartbeat = setInterval(beat, HEARTBEAT_MS);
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
      const task = store.claimNext();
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
  store.removeWorker(id);
}
