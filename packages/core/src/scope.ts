import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { alwaysLoadedText, markdownFiles } from "./compile.ts";
import { countLines } from "./memory/caps.ts";
import { aosHome } from "./paths.ts";
import type { ContextPreview, ScopeLayer } from "./system.ts";
import { inheritedMcpServers, inheritedSkills } from "./tools.ts";

/** Markdown files at `rels` (files or folders, searched recursively), relative to AOS_HOME. */
function memoryFiles(...rels: string[]): ScopeLayer["files"] {
  const home = aosHome();
  return rels
    .flatMap((rel) => {
      const full = join(home, rel);
      if (rel.endsWith(".md")) return existsSync(full) ? [rel] : [];
      return markdownFiles(full).map((f) => join(rel, f));
    })
    .map((path) => ({ path, lines: countLines(readFileSync(join(home, path), "utf8")) }));
}

/** What a task in domain/project would see: layers broad → narrow, inherited skills and MCP servers. */
export function previewContext(domain: string, project: string): ContextPreview {
  const d = `domains/${domain}`;
  const p = `${d}/projects/${project}`;
  const scope = `${domain}/${project}`;
  const layers: ScopeLayer[] = [
    { level: "core", scope: "core", loading: "always", files: memoryFiles("core/core.md") },
    { level: "you", scope: "core", loading: "always", files: memoryFiles("core/you.md") },
    { level: "domain", scope: domain, loading: "always", files: memoryFiles(`${d}/domain.md`) },
    { level: "shared", scope: domain, loading: "on-demand", files: memoryFiles(`${d}/shared`) },
    { level: "project", scope, loading: "always", files: memoryFiles(`${p}/index.md`) },
    {
      level: "project",
      scope,
      loading: "on-demand",
      files: memoryFiles(`${p}/boot.md`, `${p}/decisions`, `${p}/wiki`, `${p}/notes`),
    },
    { level: "area", scope, loading: "by-path", files: memoryFiles(`${p}/rules`) },
  ];
  const text = alwaysLoadedText(domain, project);
  return {
    domain,
    project,
    layers,
    skills: inheritedSkills(domain, project),
    mcpServers: inheritedMcpServers(domain, project),
    alwaysLoadedLines: countLines(text),
    alwaysLoadedText: text,
  };
}
