"use server";

import { AGENTS, type Agent, removeMcpServer, saveMcpServer, writeMemoryFile } from "@aos/core";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { store } from "./data";

function text(form: FormData, key: string): string {
  return String(form.get(key) ?? "").trim();
}

export async function createTask(form: FormData) {
  const [domain, project] = text(form, "project").split("/");
  const goal = text(form, "goal");
  const agent = text(form, "agent") as Agent;
  if (!domain || !project || !goal || !AGENTS.includes(agent)) {
    throw new Error("Project, goal and agent are required");
  }
  const loop = form.get("mode") === "loop";
  const budget = Number(text(form, "budget"));
  const task = store.create({
    title: text(form, "title") || (goal.split("\n")[0] ?? goal).slice(0, 80),
    goal,
    domain,
    project,
    agent,
    mode: loop ? "loop" : "single",
    planGate: form.get("planGate") === "on",
    checkCmd: text(form, "checkCmd") || null,
    maxIterations: loop ? Math.max(1, Number(text(form, "maxIterations")) || 5) : 1,
    budgetUsd: budget > 0 ? budget : null,
  });
  redirect(`/tasks/${task.id}`);
}

export async function approvePlan(id: string) {
  store.approvePlan(id);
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

export async function deleteMcpServer(scope: string, name: string) {
  removeMcpServer(scope, name);
  refresh();
}
