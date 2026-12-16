import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, parseDocument } from "yaml";
import { z } from "zod";
import { paths } from "../paths.ts";
import { AGENTS, BROWSERS, MODELS, type Model } from "../tasks/types.ts";
import { commitMemory } from "./files.ts";

/** Agent login names by agent, e.g. `{ claude: team }`, in area.yaml or project.yaml. */
export const AccountMap = z.partialRecord(z.enum(AGENTS), z.string().regex(/^[\w.-]+$/));
export type AccountMap = z.infer<typeof AccountMap>;

/** Things every task must prove, on top of its own "Done when" (area.yaml / project.yaml). */
export const AlwaysList = z.array(z.string().trim().min(1).max(200)).max(10).default([]);

/** A website for the sandbox's allowed list: a host name, optionally `*.` for its subdomains. */
export const SITE = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export const ProjectConfig = z.object({
  /** Absolute path of the code repo this project's tasks work in. */
  repo: z.string().min(1),
  agent: z.enum(AGENTS).default("claude"),
  /** Default done-check for tasks in this project. */
  check: z.string().min(1).nullable().default(null),
  /** Which login each agent uses for this project (overrides the area's). */
  accounts: AccountMap.default({}),
  /** How agents check their work in a browser (overrides the area's). */
  browser: z.enum(BROWSERS).optional(),
  always: AlwaysList,
  /**
   * Websites the project's agents may reach from their sandbox (e.g. registry.npmjs.org,
   * *.solana.com). Everything else stays blocked. Claude only: Codex runs offline.
   */
  network: z.array(z.string().regex(SITE)).max(50).default([]),
  /** Build tasks that may run at once in this project. 1 = one after another. */
  maxAgents: z.number().int().min(1).max(10).default(1),
  /** Claude models: the lead agent's, unless a task picks one, and its helpers'. */
  model: z.enum(MODELS).default("opus"),
  helperModel: z.enum(MODELS).default("sonnet"),
});
export type ProjectConfig = z.infer<typeof ProjectConfig>;

export function loadProject(domain: string, project: string): ProjectConfig {
  const file = join(paths.project(domain, project), "project.yaml");
  if (!existsSync(file)) throw new Error(`Unknown project ${domain}/${project} (no ${file})`);
  const result = ProjectConfig.safeParse(parse(readFileSync(file, "utf8")) ?? {});
  if (!result.success) throw new Error(`Invalid ${file}: ${z.prettifyError(result.error)}`);
  return result.data;
}

function subdirs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => !name.startsWith(".") && statSync(join(dir, name)).isDirectory())
    .sort();
}

export function listDomains(): string[] {
  return subdirs(paths.domains());
}

export function listProjects(domain: string): string[] {
  return subdirs(join(paths.domain(domain), "projects"));
}

/** Add one line to a project's "always" list in project.yaml (comments kept) and commit it. */
export function addAlways(domain: string, project: string, item: string): void {
  const text = item
    .trim()
    .replace(/^[-*]\s+/, "")
    .replace(/\s+/g, " ");
  if (!text) throw new Error("Nothing to add");
  if (text.length > 200) throw new Error("Keep it to one short line (200 characters)");
  const config = loadProject(domain, project);
  if (config.always.includes(text)) return;
  if (config.always.length >= 10) throw new Error(`${project} already has 10 "always" checks`);
  const file = join(paths.project(domain, project), "project.yaml");
  const doc = parseDocument(readFileSync(file, "utf8"));
  doc.set("always", [...config.always, text]);
  writeFileSync(file, doc.toString());
  commitMemory(file, `memory: always check "${text.slice(0, 60)}" for ${project}`);
}

/** How many build tasks may run at once in a project (project.yaml `maxAgents`), committed. */
export function setMaxAgents(domain: string, project: string, n: number): void {
  const value = ProjectConfig.shape.maxAgents.parse(n);
  const file = join(paths.project(domain, project), "project.yaml");
  const doc = parseDocument(readFileSync(file, "utf8"));
  doc.set("maxAgents", value);
  writeFileSync(file, doc.toString());
  commitMemory(
    file,
    `memory: ${project} runs ${value === 1 ? "1 task" : `${value} tasks`} at once`,
  );
}

/** A project's default Claude models (project.yaml `model`, `helperModel`), committed. */
export function setProjectModel(
  domain: string,
  project: string,
  which: "model" | "helperModel",
  model: Model,
): void {
  const value = ProjectConfig.shape[which].parse(model);
  const file = join(paths.project(domain, project), "project.yaml");
  const doc = parseDocument(readFileSync(file, "utf8"));
  doc.set(which, value);
  writeFileSync(file, doc.toString());
  commitMemory(
    file,
    `memory: ${project} ${which === "model" ? "agents" : "helpers"} run on ${value}`,
  );
}

/** Let a project's agents reach one more website (project.yaml `network`), committed. */
export function allowSite(domain: string, project: string, site: string): void {
  const host = site
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/:].*$/, "");
  if (!SITE.test(host)) throw new Error(`"${site}" isn't a website name like api.example.com`);
  const config = loadProject(domain, project);
  if (config.network.includes(host)) return;
  const file = join(paths.project(domain, project), "project.yaml");
  const doc = parseDocument(readFileSync(file, "utf8"));
  doc.set("network", [...config.network, host]);
  writeFileSync(file, doc.toString());
  commitMemory(file, `memory: ${project} agents may reach ${host}`);
}
