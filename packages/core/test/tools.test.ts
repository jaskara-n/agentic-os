import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { compileDomain, compileWorktree } from "../src/compile.ts";
import { addProject, initHome } from "../src/memory/init.ts";
import { paths } from "../src/paths.ts";
import {
  listMcpServers,
  listSkills,
  previewContext,
  removeMcpServer,
  saveMcpServer,
} from "../src/system.ts";
import { tempHome, tempRepo } from "./helpers.ts";

let home: string;
let repo: string;

function put(rel: string, content: string) {
  mkdirSync(dirname(join(home, rel)), { recursive: true });
  writeFileSync(join(home, rel), content);
}

beforeEach(() => {
  home = tempHome();
  initHome();
  repo = tempRepo();
  addProject("work", "api", repo);
});

describe("skills", () => {
  it("scans every scope, reading frontmatter with fallbacks", () => {
    put(
      "core/skills/research/SKILL.md",
      "---\nname: Research\ndescription: Find sources\n---\n# Body\n",
    );
    put("domains/work/skills/deploy/SKILL.md", "# Deploy to staging\nsteps\n");
    put(
      "domains/work/projects/api/skills/migrate/SKILL.md",
      "---\nname: migrate-db\n---\nRun migrations\n",
    );
    put("domains/work/skills/not-a-skill/README.md", "x");
    expect(listSkills()).toEqual([
      {
        scope: "core",
        name: "Research",
        description: "Find sources",
        path: "core/skills/research/SKILL.md",
      },
      {
        scope: "work",
        name: "deploy",
        description: "Deploy to staging",
        path: "domains/work/skills/deploy/SKILL.md",
      },
      {
        scope: "work/api",
        name: "migrate-db",
        description: "Run migrations",
        path: "domains/work/projects/api/skills/migrate/SKILL.md",
      },
    ]);
  });

  it("accepts unquoted colons in frontmatter, as agent CLIs do", () => {
    put(
      "core/skills/pr/SKILL.md",
      "---\nname: pr\ndescription: Write PRs: what, why, how to test\n---\n",
    );
    expect(listSkills()[0]?.description).toBe("Write PRs: what, why, how to test");
  });
});

describe("MCP servers", () => {
  it("saves, lists and removes servers per scope as pretty JSON", () => {
    saveMcpServer("core", "github", { command: "gh-mcp", args: ["serve"], env: { A: "1" } });
    saveMcpServer("work/api", "docs", { type: "http", url: "https://x.dev/mcp" });
    expect(readFileSync(join(home, "core/mcp.json"), "utf8")).toBe(
      `${JSON.stringify({ mcpServers: { github: { command: "gh-mcp", args: ["serve"], env: { A: "1" } } } }, null, 2)}\n`,
    );
    expect(listMcpServers().map((s) => `${s.scope}:${s.name}`)).toEqual([
      "core:github",
      "work/api:docs",
    ]);
    saveMcpServer("core", "github", { command: "gh-mcp" });
    expect(listMcpServers()[0]?.config).toEqual({ command: "gh-mcp" });
    removeMcpServer("core", "github");
    expect(listMcpServers().map((s) => s.name)).toEqual(["docs"]);
    expect(() => removeMcpServer("core", "github")).toThrow(/No MCP server/);
  });

  it("rejects names defined in another scope, bad configs and unknown scopes", () => {
    saveMcpServer("work", "github", { command: "gh-mcp" });
    expect(() => saveMcpServer("work/api", "github", { command: "x" })).toThrow(
      /already defined in work/,
    );
    expect(() => saveMcpServer("core", "web", { type: "http", url: "not a url" })).toThrow(
      /Invalid MCP server config/,
    );
    expect(() => saveMcpServer("core", "web", { command: "x", extra: 1 })).toThrow(
      /Invalid MCP server config/,
    );
    expect(() => saveMcpServer("nope/api", "web", { command: "x" })).toThrow(/Unknown scope/);
    expect(() => saveMcpServer("../etc", "web", { command: "x" })).toThrow(/Invalid scope/);
  });
});

describe("previewContext", () => {
  it("lists layers broad to narrow with the exact always-loaded text", () => {
    put("domains/work/shared/glossary.md", "# Glossary\n");
    put("domains/work/projects/api/wiki/auth.md", "# Auth\n");
    put("domains/work/projects/api/rules/api.md", '---\npaths: ["src/**"]\n---\nrule\n');
    put("core/skills/research/SKILL.md", "Research\n");
    saveMcpServer("work", "github", { command: "gh-mcp" });

    const preview = previewContext("work", "api");
    expect(
      preview.layers.map((l) => [l.level, l.scope, l.loading, l.files.map((f) => f.path)]),
    ).toEqual([
      ["core", "core", "always", ["core/core.md"]],
      ["you", "core", "always", ["core/you.md"]],
      ["domain", "work", "always", ["domains/work/domain.md"]],
      ["shared", "work", "on-demand", ["domains/work/shared/glossary.md"]],
      ["project", "work/api", "always", ["domains/work/projects/api/index.md"]],
      [
        "project",
        "work/api",
        "on-demand",
        ["domains/work/projects/api/boot.md", "domains/work/projects/api/wiki/auth.md"],
      ],
      ["area", "work/api", "by-path", ["domains/work/projects/api/rules/api.md"]],
    ]);
    expect(preview.layers[3]?.files[0]?.lines).toBe(1);
    expect(preview.skills.map((s) => s.name)).toEqual(["research"]);
    expect(preview.mcpServers.map((s) => s.name)).toEqual(["github"]);

    compileDomain("work");
    compileWorktree({ domain: "work", project: "api" }, repo);
    const compiled =
      readFileSync(join(paths.agentConfig("work", "claude"), "CLAUDE.md"), "utf8") +
      readFileSync(join(repo, "AGENTS.md"), "utf8");
    expect(preview.alwaysLoadedText).toBe(compiled);
    expect(preview.alwaysLoadedText).toContain("glossary.md");
    expect(preview.alwaysLoadedLines).toBe(compiled.trimEnd().split("\n").length);
  });
});
