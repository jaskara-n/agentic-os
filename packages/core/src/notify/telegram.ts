import { loadProject } from "../memory/project.ts";
import type { TaskStore } from "../tasks/store.ts";
import { ACTIVE } from "../tasks/types.ts";
import type { Notifier } from "./types.ts";

interface TelegramConfig {
  token: string;
  chatId: string;
}

export function telegramConfig(env: NodeJS.ProcessEnv = process.env): TelegramConfig | undefined {
  const token = env.AOS_TELEGRAM_TOKEN;
  const chatId = env.AOS_TELEGRAM_CHAT_ID;
  return token && chatId ? { token, chatId } : undefined;
}

async function call(token: string, method: string, body: object): Promise<unknown> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { ok: boolean; result?: unknown; description?: string };
  if (!json.ok) throw new Error(`Telegram ${method}: ${json.description ?? res.status}`);
  return json.result;
}

export function telegramNotifier(config: TelegramConfig): Notifier {
  return {
    async send(text) {
      await call(config.token, "sendMessage", {
        chat_id: config.chatId,
        text: text.slice(0, 4000),
      });
    },
  };
}

/**
 * `/new <area>/<project> <goal>`: queue a task with the project's agent and check. From the phone a
 * task always writes a plan first, so nothing changes until you approve it.
 */
function newTask(store: TaskStore, text: string): string {
  const match = /^\S+\s+([\w.-]+)\/([\w.-]+)\s+([\s\S]+)$/.exec(text.trim());
  if (!match) return "Usage: /new <area>/<project> <what to do>";
  const [, domain = "", project = "", goal = ""] = match;
  let config: ReturnType<typeof loadProject>;
  try {
    config = loadProject(domain, project);
  } catch {
    return `No project ${domain}/${project}`;
  }
  const task = store.create({
    title: (goal.split("\n")[0] ?? goal).slice(0, 80),
    goal: goal.trim(),
    domain,
    project,
    agent: config.agent,
    mode: "single",
    planGate: true,
    checkCmd: config.check,
  });
  return `Queued ${task.id}. It will send you a plan to /approve first.`;
}

/** Answer one bot command. Pure apart from the store, so it is easy to test. */
export function handleCommand(store: TaskStore, text: string): string {
  const [command = "", id = ""] = text.trim().split(/\s+/);
  const name = command.replace(/@.*$/, "");
  if (name === "/list") {
    const tasks = store
      .list()
      .filter((t) => ACTIVE.includes(t.status) || t.status === "awaiting_approval");
    if (tasks.length === 0) return "Nothing running or waiting.";
    return tasks.map((t) => `${t.id} ${t.status} ${t.domain}/${t.project}: ${t.title}`).join("\n");
  }
  if (name === "/new") return newTask(store, text);
  if (name === "/answer") {
    const answers = text.trim().split(/\s+/).slice(2).join(" ");
    if (!store.get(id)) return `No task ${id || "(missing id)"}`;
    try {
      return `${id}: ${store.approvePlan(id, answers).status}, the agent replies next`;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }
  if (!["/stop", "/approve", "/status"].includes(name))
    return "Commands: /new <area>/<project> <goal>, /list, /status <id>, /stop <id>, /approve <id>, /answer <id> <your reply>";
  const task = store.get(id);
  if (!task) return `No task ${id || "(missing id)"}`;
  if (name === "/stop") return `${id}: ${store.requestStop(id).status}, stop requested`;
  if (name === "/approve") {
    if (task.status !== "awaiting_approval")
      return `${id} is ${task.status}, not awaiting approval`;
    try {
      return `${id}: ${store.approvePlan(id).status}`;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }
  const lines = [
    `${task.id} ${task.status} (${task.agent}, ${task.iterations}/${task.maxIterations} iterations, $${task.costUsd.toFixed(2)})`,
    task.title,
  ];
  if (task.status === "awaiting_approval" && task.plan) lines.push("", task.plan);
  if (task.error) lines.push(`Error: ${task.error}`);
  return lines.join("\n");
}

interface Update {
  update_id: number;
  message?: { chat: { id: number }; text?: string };
}

/** Long-poll Telegram forever; only messages from the configured chat are obeyed. */
export async function startTelegramBot(store: TaskStore): Promise<never> {
  const config = telegramConfig();
  if (!config) throw new Error("Set AOS_TELEGRAM_TOKEN and AOS_TELEGRAM_CHAT_ID");
  let offset = 0;
  for (;;) {
    let updates: Update[];
    try {
      updates = (await call(config.token, "getUpdates", { offset, timeout: 30 })) as Update[];
    } catch (err) {
      console.error(String(err));
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    for (const update of updates) {
      offset = update.update_id + 1;
      const msg = update.message;
      if (!msg?.text || String(msg.chat.id) !== config.chatId) continue;
      await call(config.token, "sendMessage", {
        chat_id: config.chatId,
        text: handleCommand(store, msg.text),
      });
    }
  }
}
