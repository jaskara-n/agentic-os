import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { paths } from "../paths.ts";
import { AGENTS } from "../tasks/types.ts";

export const ProjectConfig = z.object({
  /** Absolute path of the code repo this project's tasks work in. */
  repo: z.string().min(1),
  agent: z.enum(AGENTS).default("claude"),
  /** Default done-check for tasks in this project. */
  check: z.string().min(1).nullable().default(null),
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
