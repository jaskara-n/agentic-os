"use server";

import {
  AGENTS,
  type Agent,
  acceptTask as accept,
  addAlways,
  addProject,
  allowSite,
  applyProposal,
  BROWSERS,
  type Browser,
  createSkill,
  loadProject,
  MODELS,
  type Model,
  QUEUE_HOW,
  type QueueHow,
  removeMcpServer,
  removeSkill,
  saveImages,
  saveMcpServer,
  setMaxAgents,
  setProjectAutoSave,
  setProjectModel,
  undoProposal,
  WRAPS,
  type Wrap,
  withImages,
  writeMemoryFile,
} from "@aos/core";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { store } from "./data";

function text(form: FormData, key: string): string {
  return String(form.get(key) ?? "").trim();
}

/** Images pasted into a message box, saved to the task's uploads folder; returns their paths. */
async function pastedImages(id: string, form: FormData): Promise<string[]> {
  const files = form.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);
  const uploads = await Promise.all(
    files.map(async (f) => ({ type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) })),
  );
  return saveImages(id, uploads);
}

export async function createTask(form: FormData) {
  const [domain, project] = text(form, "project").split("/");
  const goal = text(form, "goal");
  const agent = text(form, "agent") as Agent;
  if (!domain || !project || !goal || !AGENTS.includes(agent)) {
    throw new Error("Project, goal and agent are required");
  }
  const kind =
    (["chat", "interview", "design"] as const).find((k) => k === form.get("kind")) ?? "build";
  const interview = kind !== "build";
  const loop = !interview && form.get("mode") === "loop";
  const budget = Number(text(form, "budget"));
  const task = store.create({
    title: text(form, "title") || (goal.split("\n")[0] ?? goal).slice(0, 80),
    goal,
    domain,
    project,
    agent,
    mode: loop ? "loop" : "single",
    kind,
    planGate: form.get("planGate") === "on",
    checkCmd: interview ? null : text(form, "checkCmd") || null,
    maxIterations: loop ? Math.max(1, Number(text(form, "maxIterations")) || 5) : 1,
    budgetUsd: budget > 0 ? budget : null,
    account: /^[\w.-]+$/.test(text(form, "account")) ? text(form, "account") : null,
    browser: interview
      ? "none"
      : BROWSERS.includes(text(form, "browser") as Browser)
        ? (text(form, "browser") as Browser)
        : null,
  });
  const images = await pastedImages(task.id, form);
  if (images.length > 0) store.update(task.id, { goal: withImages(goal, images) });
  redirect(`/tasks/${task.id}`);
}

/** Add a project; a new or empty folder gets git and a first commit. Returns an error or null. */
export async function createProject(_prev: string | null, form: FormData): Promise<string | null> {
  const domain = text(form, "domain");
  const name = text(form, "name");
  const repo = text(form, "repo") || `~/projects/${name}`;
  const agent = text(form, "agent") as Agent;
  if (!domain || !name) return "Pick an area and give the project a name.";
  if (!AGENTS.includes(agent)) return "Pick Claude or Codex.";
  try {
    addProject(domain, name, repo, { agent, check: text(form, "check") || undefined });
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  redirect("/projects");
}

export async function approvePlan(id: string) {
  store.approvePlan(id);
  refresh();
}

/**
 * Your move in a conversation, picked by the button you pressed: send a reply, ask it to write
 * something (what you typed goes in as your last message), or end it. Returns an error or null.
 */
export async function converse(
  id: string,
  _prev: string | null,
  form: FormData,
): Promise<string | null> {
  const intent = text(form, "intent");
  try {
    const message = withImages(
      text(form, "message").slice(0, 20_000),
      intent === "end" ? [] : await pastedImages(id, form),
    );
    if (intent === "say") store.say(id, message);
    else if (intent === "end") store.endConversation(id);
    else if (WRAPS.includes(intent as Wrap)) store.requestWrap(id, intent as Wrap, message);
    else return "Pick what to do.";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  refresh();
  return null;
}

/** Queue the build tasks you ticked from a conversation's task list, with the project's agent. */
/** "0,1,2:opus" from each session's model menu: the model per step; empty = project default. */
function modelPicks(form: FormData): Record<number, Model> {
  const out: Record<number, Model> = {};
  for (const value of form.getAll("model")) {
    const [steps = "", model = ""] = String(value).split(":");
    if (!(MODELS as readonly string[]).includes(model)) continue;
    for (const i of steps.split(",").map(Number)) {
      if (Number.isInteger(i) && i >= 0) out[i] = model as Model;
    }
  }
  return out;
}

export async function queueSuggestedTasks(id: string, messageId: number, form: FormData) {
  const task = store.get(id);
  if (!task) throw new Error(`Task ${id} not found`);
  const picks = form
    .getAll("pick")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 0);
  store.queueSuggested(
    id,
    messageId,
    picks,
    { agent: loadProject(task.domain, task.project).agent },
    (QUEUE_HOW as readonly string[]).includes(String(form.get("how")))
      ? (form.get("how") as QueueHow)
      : "sessions",
    modelPicks(form),
  );
  refresh();
}

export async function makeAlways(id: number, form: FormData) {
  const p = store.proposal(id);
  if (p?.status !== "pending") throw new Error("This suggestion was already handled");
  addAlways(p.domain, p.project, text(form, "content") || p.content);
  store.setProposal(id, { status: "approved" });
  refresh();
}

/** Accept and merge into your code. Returns why it couldn't, or null. */
export async function acceptTask(id: string): Promise<string | null> {
  try {
    accept(store, id);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  refresh();
  return null;
}

/** Start a queued task now, without waiting for the tasks it was ordered after. */
export async function startWithoutWaiting(id: string) {
  store.stopWaiting(id);
  refresh();
}

export async function setProjectAgents(domain: string, project: string, form: FormData) {
  setMaxAgents(domain, project, Number(text(form, "agents")) || 1);
  refresh();
}

const pickModel = (form: FormData) => {
  const m = text(form, "model");
  return (MODELS as readonly string[]).includes(m) ? (m as Model) : null;
};

export async function setProjectModels(
  domain: string,
  project: string,
  which: "model" | "helperModel",
  form: FormData,
) {
  const model = pickModel(form);
  if (model) setProjectModel(domain, project, which, model);
  refresh();
}

/** Tell a task's agent something, optionally moving it to another model; returns an error. */
export async function messageAgent(id: string, form: FormData): Promise<string | null> {
  try {
    const task = store.get(id);
    const picked = pickModel(form);
    // Only a real change: the menu shows the model it already runs on.
    const now = task ? (task.model ?? loadProject(task.domain, task.project).model) : null;
    const message = withImages(text(form, "text"), await pastedImages(id, form));
    store.sendToAgent(id, message, picked && picked !== now ? picked : undefined);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  refresh();
  return null;
}

/** A queued task's model; empty = the project's. */
export async function setTaskModel(id: string, form: FormData) {
  if (store.get(id)?.status !== "queued")
    throw new Error("The model can only change before it starts");
  store.update(id, { model: pickModel(form) });
  refresh();
}

export async function rejectTask(id: string, form: FormData) {
  store.review(id, "rejected", text(form, "note").slice(0, 500) || null);
  refresh();
}

export async function stopTask(id: string) {
  store.requestStop(id);
  refresh();
}

export async function saveMemoryFile(path: string, content: string) {
  writeMemoryFile(path, content);
  refresh();
}

export async function addMcpServer(form: FormData) {
  const scope = text(form, "scope");
  const name = text(form, "name");
  const kind = text(form, "kind");
  if (!scope || !/^[\w-]+$/.test(name))
    throw new Error("Scope and a simple name (letters, numbers, -) are required");
  const config =
    kind === "http"
      ? { type: "http", url: text(form, "url") }
      : { command: text(form, "command"), args: text(form, "args").split(/\s+/).filter(Boolean) };
  saveMcpServer(scope, name, config);
  refresh();
}

export async function addSkill(form: FormData) {
  createSkill(
    text(form, "scope"),
    text(form, "name").toLowerCase(),
    text(form, "description"),
    text(form, "instructions"),
  );
  refresh();
}

export async function deleteSkill(scope: string, name: string) {
  removeSkill(scope, name);
  refresh();
}

export async function deleteMcpServer(scope: string, name: string) {
  removeMcpServer(scope, name);
  refresh();
}

export async function approveProposal(id: number, form: FormData) {
  const p = store.proposal(id);
  if (p?.status !== "pending") throw new Error("This suggestion was already handled");
  const commit = applyProposal(p, text(form, "content") || p.content);
  store.setProposal(id, { status: "approved", commit });
  refresh();
}

export async function rejectProposal(id: number) {
  store.setProposal(id, { status: "rejected" });
  refresh();
}

/** Save several suggestions as written. Returns what couldn't be saved, or null. */
export async function approveProposals(ids: number[]): Promise<string | null> {
  const failed: string[] = [];
  for (const id of ids) {
    const p = store.proposal(id);
    if (p?.status !== "pending") continue;
    try {
      store.setProposal(id, { status: "approved", commit: applyProposal(p, p.content) });
    } catch (e) {
      failed.push(`${p.target.replace(/^project\//, "")}: ${e instanceof Error ? e.message : e}`);
    }
  }
  refresh();
  return failed.length > 0 ? `Not saved: ${failed.join("; ")}` : null;
}

export async function rejectProposals(ids: number[]): Promise<null> {
  for (const id of ids) {
    if (store.proposal(id)?.status === "pending") store.setProposal(id, { status: "rejected" });
  }
  refresh();
  return null;
}

/** Returns an error message for the button to show, or null when undone. */
export async function undoSuggestion(id: number): Promise<string | null> {
  const p = store.proposal(id);
  if (!p || (p.status !== "auto" && p.status !== "approved")) return "Already undone";
  try {
    undoProposal(p);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  store.setProposal(id, { status: "undone" });
  refresh();
  return null;
}

export async function toggleAutoSave(domain: string, project: string, on: boolean) {
  setProjectAutoSave(domain, project, on);
  refresh();
}

/** Let a project's agents reach a website the agent said it needed. */
export async function allowProjectSite(domain: string, project: string, site: string) {
  allowSite(domain, project, site);
  refresh();
}
