import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  codexConfigWithMemoriesOff,
  codexTopLevel,
  compileDomain,
  compileWorktree,
} from "../src/compile.ts";
import { addProject, initHome } from "../src/memory/init.ts";
import { paths } from "../src/paths.ts";
import { saveMcpServer } from "../src/tools.ts";
import { tempHome, tempRepo } from "./helpers.ts";

beforeEach(() => {
  tempHome();
  initHome();
});

describe("compileDomain", () => {
  it("writes instructions and memory-off config for both agents", () => {
    compileDomain("work");
    const claudeDir = paths.agentConfig("work", "claude");
    const codexDir = paths.agentConfig("work", "codex");
    const md = readFileSync(join(claudeDir, "CLAUDE.md"), "utf8");
    expect(md).toContain("<!-- source: core/core.md -->");
    expect(md).toContain("<!-- source: core/you.md -->");
    expect(md).toContain("<!-- source: domains/work/domain.md -->");
    expect(md).toContain("Never push to main");
    expect(readFileSync(join(codexDir, "AGENTS.md"), "utf8")).toBe(md);
    expect(JSON.parse(readFileSync(join(claudeDir, "settings.json"), "utf8"))).toEqual({
      autoMemoryEnabled: false,
      cleanupPeriodDays: 365,
      sandbox: { enabled: true, failIfUnavailable: true },
      attribution: { commit: "", pr: "" },
    });
    expect(readFileSync(join(codexDir, "config.toml"), "utf8")).toBe(
      'commit_attribution = ""\n\n[features]\nmemories = false\n',
    );
  });

  it("keeps other settings when recompiling", () => {
    compileDomain("work");
    const file = join(paths.agentConfig("work", "claude"), "settings.json");
    writeFileSync(file, JSON.stringify({ theme: "dark", autoMemoryEnabled: true }));
    compileDomain("work");
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      theme: "dark",
      autoMemoryEnabled: false,
    });
  });

  it("sets codex top-level keys before any table, replacing existing values", () => {
    expect(codexTopLevel('model = "x"\n[features]\na = 1\n', "commit_attribution", '""')).toBe(
      'commit_attribution = ""\nmodel = "x"\n[features]\na = 1\n',
    );
    expect(codexTopLevel('commit_attribution = "Codex"\n[t]\n', "commit_attribution", '""')).toBe(
      'commit_attribution = ""\n[t]\n',
    );
  });

  it("forces codex memories off in any config.toml", () => {
    expect(codexConfigWithMemoriesOff('model = "x"')).toBe(
      'model = "x"\n\n[features]\nmemories = false\n',
    );
    expect(
      codexConfigWithMemoriesOff(
        "[features]\nmemories = true\nfoo = 1\n[other]\nmemories = true\n",
      ),
    ).toBe("[features]\nmemories = false\nfoo = 1\n[other]\nmemories = true\n");
    expect(codexConfigWithMemoriesOff("[features]\nfoo = 1\n")).toBe(
      "[features]\nmemories = false\nfoo = 1\n",
    );
  });
});

describe("compileWorktree", () => {
  it("writes git-excluded AGENTS.md + CLAUDE.md when the repo has none", () => {
    const repo = tempRepo();
    addProject("work", "api", repo);
    expect(compileWorktree({ domain: "work", project: "api" }, repo)).toEqual({
      context: null,
      mcpConfig: null,
    });
    expect(readFileSync(join(repo, "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n");
    const agents = readFileSync(join(repo, "AGENTS.md"), "utf8");
    expect(agents).toContain("# api");
    expect(agents).toContain(paths.project("work", "api"));
    expect(readFileSync(join(repo, ".git/info/exclude"), "utf8")).toContain(
      "/AGENTS.md\n/CLAUDE.md\n",
    );
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" })).toBe(
      "",
    );
    expect(existsSync(join(repo, "CLAUDE.local.md"))).toBe(false);
  });

  it("returns the context instead when the repo tracks its own AGENTS.md", () => {
    const repo = tempRepo({ "AGENTS.md": "team rules\n" });
    addProject("work", "api", repo);
    const { context } = compileWorktree({ domain: "work", project: "api" }, repo);
    expect(context).toContain("# api");
    expect(readFileSync(join(repo, "AGENTS.md"), "utf8")).toBe("team rules\n");
    expect(existsSync(join(repo, "CLAUDE.md"))).toBe(false);
  });

  it("writes rules and inherited skills (git-excluded) and merges MCP servers outside the worktree", () => {
    const repo = tempRepo({ "README.md": "hi\n", ".claude/skills/own/SKILL.md": "team skill\n" });
    const project = addProject("work", "api", repo);
    const rule = '---\npaths: ["src/api/**"]\n---\nValidate input.\n';
    mkdirSync(join(project, "rules"), { recursive: true });
    writeFileSync(join(project, "rules", "api.md"), rule);
    for (const [dir, body] of [
      [paths.core(), "core version"],
      [paths.domain("work"), "work version"],
      [project, "team skill"],
    ] as const) {
      mkdirSync(join(dir, "skills", "deploy"), { recursive: true });
      writeFileSync(join(dir, "skills", "deploy", "SKILL.md"), body);
    }
    mkdirSync(join(project, "skills", "own"), { recursive: true });
    writeFileSync(join(project, "skills", "own", "SKILL.md"), "ours");
    saveMcpServer("core", "docs", { type: "http", url: "https://docs.example/mcp" });
    saveMcpServer("work/api", "db", { command: "db-mcp", args: ["--ro"] });

    const { mcpConfig } = compileWorktree({ domain: "work", project: "api" }, repo);
    expect(readFileSync(join(repo, ".claude/rules/api.md"), "utf8")).toBe(rule);
    for (const root of [".claude/skills", ".agents/skills"]) {
      expect(readFileSync(join(repo, root, "deploy/SKILL.md"), "utf8")).toBe("team skill");
    }
    // A skill the repo tracks is left alone.
    expect(readFileSync(join(repo, ".claude/skills/own/SKILL.md"), "utf8")).toBe("team skill\n");
    expect(readFileSync(join(repo, ".agents/skills/own/SKILL.md"), "utf8")).toBe("ours");
    expect(readFileSync(join(repo, ".git/info/exclude"), "utf8")).toContain(
      "/.claude/rules/\n/.claude/skills/\n/.agents/skills/\n",
    );
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" })).toBe(
      "",
    );
    expect(mcpConfig).toBe(`${repo}.mcp.json`);
    expect(JSON.parse(readFileSync(`${repo}.mcp.json`, "utf8"))).toEqual({
      mcpServers: {
        docs: { type: "http", url: "https://docs.example/mcp" },
        db: { command: "db-mcp", args: ["--ro"] },
      },
    });
    expect(readFileSync(join(repo, "AGENTS.md"), "utf8")).toContain("Area rules: .claude/rules");
  });
});
