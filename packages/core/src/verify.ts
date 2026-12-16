import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { loadArea } from "./accounts.ts";
import { loadProject } from "./memory/project.ts";
import { paths } from "./paths.ts";
import type { Agent, Browser } from "./tasks/types.ts";
import type { McpServerConfig } from "./tools.ts";
import { TASK_DIR } from "./workspace.ts";

/** The agent's proof, in the task folder: one line per "done when" item. */
export const PROOF_FILE = "verify.md";
/** Where the agent saves screenshots, inside the task folder. */
export const SHOTS_DIR = "shots";
/** Name of the built-in headless browser tool server. */
export const BROWSER_SERVER = "aos-browser";
const IMAGE = /\.(png|jpe?g|webp)$/i;

export interface ResolvedBrowser {
  browser: Browser;
  from: "task" | "project" | "area" | "default";
}

/**
 * Narrowest wins: the task's choice, then the project's, then the area's, then none.
 * Your Chrome is a Claude feature: Codex tasks get the headless browser instead.
 */
export function resolveBrowser(task: {
  domain: string;
  project: string;
  agent: Agent;
  browser?: Browser | null;
}): ResolvedBrowser {
  const pick = (): ResolvedBrowser => {
    if (task.browser) return { browser: task.browser, from: "task" };
    const project = loadProject(task.domain, task.project).browser;
    if (project) return { browser: project, from: "project" };
    const area = loadArea(task.domain).browser;
    if (area) return { browser: area, from: "area" };
    return { browser: "none", from: "default" };
  };
  const chosen = pick();
  return chosen.browser === "chrome" && task.agent !== "claude"
    ? { ...chosen, browser: "headless" }
    : chosen;
}

/** A free local port, so tasks running at the same time never fight over one. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() =>
        typeof address === "object" && address
          ? resolve(address.port)
          : reject(new Error("no port")),
      );
    });
  });
}

/**
 * Headless Playwright for one task: a fresh profile (no logins), screenshots into the task's
 * shots folder, and only the task's own app reachable.
 */
export function browserServer(worktreeDir: string, port: number): McpServerConfig {
  return {
    command: "npx",
    args: [
      "-y",
      "@playwright/mcp@0.0.86",
      "--headless",
      "--isolated",
      "--output-dir",
      join(worktreeDir, TASK_DIR, SHOTS_DIR),
      "--allowed-origins",
      `http://localhost:${port};http://127.0.0.1:${port}`,
    ],
  };
}

/** The proof the agent wrote this run, or null if it wrote none. */
export function readProof(worktreeDir: string): string | null {
  const file = join(worktreeDir, TASK_DIR, PROOF_FILE);
  const text = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  return text ? text.slice(0, 20_000) : null;
}

/** Copy the task's screenshots out of its worktree (which gets deleted). Returns how many. */
export function keepScreenshots(worktreeDir: string, taskId: string): number {
  const from = join(worktreeDir, TASK_DIR, SHOTS_DIR);
  if (!existsSync(from)) return 0;
  const images = readdirSync(from, { recursive: true, encoding: "utf8" })
    .filter((f) => IMAGE.test(f))
    .slice(0, 40);
  if (images.length === 0) return 0;
  mkdirSync(paths.proof(taskId), { recursive: true });
  for (const f of images)
    copyFileSync(join(from, f), join(paths.proof(taskId), f.replaceAll("/", "_")));
  return images.length;
}

/** Screenshot file names kept for a task. */
export function screenshots(taskId: string): string[] {
  const dir = paths.proof(taskId);
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => IMAGE.test(f))
        .sort()
    : [];
}

/** Absolute path of one kept screenshot, or null if the name isn't one of them. */
export function screenshotFile(taskId: string, name: string): string | null {
  if (!/^[\w-]+$/.test(taskId) || !screenshots(taskId).includes(name)) return null;
  return join(paths.proof(taskId), name);
}
