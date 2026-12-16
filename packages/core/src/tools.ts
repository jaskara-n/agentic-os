import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { commitMemory } from "./memory/files.ts";
import { listDomains, listProjects } from "./memory/project.ts";
import { aosHome, paths } from "./paths.ts";
import type { McpServerInfo, Scope, SkillInfo } from "./system.ts";

const NAME = /^\w[\w.-]*$/;

/** Folder of a scope: "core", "<domain>" or "<domain>/<project>". */
export function scopeDir(scope: Scope): string {
  if (scope === "core") return paths.core();
  const [domain, project, ...rest] = scope.split("/");
  if (
    !domain ||
    !NAME.test(domain) ||
    rest.length > 0 ||
    (project !== undefined && !NAME.test(project))
  ) {
    throw new Error(`Invalid scope: ${scope}`);
  }
  return project === undefined ? paths.domain(domain) : paths.project(domain, project);
}

/** Every scope that exists, broad → narrow. */
function allScopes(): Scope[] {
  return ["core", ...listDomains().flatMap((d) => [d, ...listProjects(d).map((p) => `${d}/${p}`)])];
}

/** The scopes a task in domain/project inherits from, broad → narrow. */
export function inheritedScopes(domain: string, project: string): Scope[] {
  return ["core", domain, `${domain}/${project}`];
}

/**
 * YAML frontmatter, falling back to plain `key: value` lines: people write unquoted colons
 * ("description: Use for X: Y"), which strict YAML rejects but agent CLIs accept.
 */
function parseFrontmatter(raw: string): unknown {
  try {
    return parse(raw);
  } catch {
    return Object.fromEntries(
      raw.split("\n").flatMap((line) => {
        const i = line.indexOf(":");
        return i > 0 ? [[line.slice(0, i).trim(), line.slice(i + 1).trim()]] : [];
      }),
    );
  }
}

function parseSkill(scope: Scope, file: string): SkillInfo {
  const text = readFileSync(file, "utf8");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  const meta = match ? parseFrontmatter(match[1] ?? "") : null;
  const field = (key: string) => {
    const value = meta && typeof meta === "object" ? (meta as Record<string, unknown>)[key] : null;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const firstLine =
    text
      .slice(match?.[0].length ?? 0)
      .split("\n")
      .map((line) => line.replace(/^#+\s*/, "").trim())
      .find(Boolean) ?? "";
  return {
    scope,
    name: field("name") ?? basename(dirname(file)),
    description: field("description") ?? firstLine,
    path: relative(aosHome(), file),
  };
}

function skillsIn(scope: Scope): SkillInfo[] {
  const dir = join(scopeDir(scope), "skills");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .map((name) => join(dir, name, "SKILL.md"))
    .filter((file) => existsSync(file))
    .map((file) => parseSkill(scope, file));
}

/** Skills (folders with SKILL.md) found in core/skills, domains/<d>/skills, domains/<d>/projects/<p>/skills. */
export function listSkills(): SkillInfo[] {
  return allScopes().flatMap(skillsIn);
}

/** Skills a task in domain/project gets; a narrower skill replaces a broader one with the same folder name. */
export function inheritedSkills(domain: string, project: string): SkillInfo[] {
  const byFolder = new Map<string, SkillInfo>();
  for (const skill of inheritedScopes(domain, project).flatMap(skillsIn)) {
    const folder = basename(dirname(skill.path));
    byFolder.delete(folder);
    byFolder.set(folder, skill);
  }
  return [...byFolder.values()];
}

/** Skill folder names: lowercase letters, digits and dashes (what Claude and Codex accept). */
export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

function skillDir(scope: Scope, name: string): string {
  if (!SKILL_NAME.test(name)) {
    throw new Error("Skill names use lowercase letters, digits and dashes, e.g. release-notes");
  }
  return join(scopeDir(scope), "skills", name);
}

/** Create skills/<name>/SKILL.md in a scope and commit it. Refuses to overwrite an existing skill. */
export function createSkill(
  scope: Scope,
  name: string,
  description: string,
  instructions: string,
): string {
  const dir = skillDir(scope, name);
  if (!statSync(scopeDir(scope), { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`Unknown scope: ${scope}`);
  }
  if (existsSync(dir)) throw new Error(`A skill called "${name}" already exists in ${scope}`);
  const summary = description.replace(/\s+/g, " ").trim();
  if (!summary) throw new Error("Say when agents should use the skill");
  const file = join(dir, "SKILL.md");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    file,
    `---\n${stringify({ name, description: summary.slice(0, 1024) }).trim()}\n---\n\n${instructions.trim()}\n`,
  );
  commitMemory(file, `skill: add ${name}`);
  return relative(aosHome(), file);
}

/** Delete a skill folder (SKILL.md and any files next to it) and commit the removal. */
export function removeSkill(scope: Scope, name: string): void {
  const dir = skillDir(scope, name);
  if (!existsSync(join(dir, "SKILL.md"))) throw new Error(`No skill "${name}" in ${scope}`);
  rmSync(dir, { recursive: true, force: true });
  commitMemory(dir, `skill: remove ${name}`);
}

const StringMap = z.record(z.string(), z.string());
export const McpServerConfig = z.union([
  z.strictObject({
    type: z.literal("stdio").optional(),
    command: z.string().min(1),
    args: z.array(z.string()).optional(),
    env: StringMap.optional(),
  }),
  z.strictObject({
    type: z.enum(["http", "sse"]),
    url: z.url(),
    headers: StringMap.optional(),
  }),
]);
export type McpServerConfig = z.infer<typeof McpServerConfig>;

const McpFile = z.looseObject({
  mcpServers: z.record(z.string(), McpServerConfig).default({}),
});

function mcpFile(scope: Scope): string {
  return join(scopeDir(scope), "mcp.json");
}

function readMcp(scope: Scope): z.infer<typeof McpFile> {
  const file = mcpFile(scope);
  if (!existsSync(file)) return { mcpServers: {} };
  const result = McpFile.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!result.success) throw new Error(`Invalid ${file}: ${z.prettifyError(result.error)}`);
  return result.data;
}

function writeMcp(scope: Scope, data: z.infer<typeof McpFile>): void {
  writeFileSync(mcpFile(scope), `${JSON.stringify(data, null, 2)}\n`);
}

function serversIn(scope: Scope): McpServerInfo[] {
  return Object.entries(readMcp(scope).mcpServers).map(([name, config]) => ({
    scope,
    name,
    config,
  }));
}

/** MCP servers from core/mcp.json, domains/<d>/mcp.json, domains/<d>/projects/<p>/mcp.json ({ mcpServers: {...} }). */
export function listMcpServers(): McpServerInfo[] {
  return allScopes().flatMap(serversIn);
}

/** MCP servers a task in domain/project gets (core + domain + project). */
export function inheritedMcpServers(domain: string, project: string): McpServerInfo[] {
  return inheritedScopes(domain, project).flatMap(serversIn);
}

/** Add or replace a server in that scope's mcp.json. Rejects names already defined in another scope. */
export function saveMcpServer(scope: Scope, name: string, config: Record<string, unknown>): void {
  if (!/^[\w-]+$/.test(name)) {
    throw new Error("MCP server names may only contain letters, digits, '_' and '-'");
  }
  if (!statSync(scopeDir(scope), { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`Unknown scope: ${scope}`);
  }
  const clash = listMcpServers().find((s) => s.name === name && s.scope !== scope);
  if (clash) throw new Error(`MCP server "${name}" is already defined in ${clash.scope}`);
  const result = McpServerConfig.safeParse(config);
  if (!result.success)
    throw new Error(`Invalid MCP server config: ${z.prettifyError(result.error)}`);
  const data = readMcp(scope);
  data.mcpServers[name] = result.data;
  writeMcp(scope, data);
}

export function removeMcpServer(scope: Scope, name: string): void {
  const data = readMcp(scope);
  if (!(name in data.mcpServers)) throw new Error(`No MCP server "${name}" in ${scope}`);
  delete data.mcpServers[name];
  writeMcp(scope, data);
}
