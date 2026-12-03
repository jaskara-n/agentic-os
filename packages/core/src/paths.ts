import { homedir } from "node:os";
import { join } from "node:path";

/** Root of all agentic-os state: memory repos, database, worktrees, per-domain agent config. */
export function aosHome(): string {
  return process.env.AOS_HOME ?? join(homedir(), "agentic-os");
}

export const paths = {
  db: () => join(aosHome(), "aos.db"),
  core: () => join(aosHome(), "core"),
  domains: () => join(aosHome(), "domains"),
  domain: (domain: string) => join(aosHome(), "domains", domain),
  project: (domain: string, project: string) =>
    join(aosHome(), "domains", domain, "projects", project),
  /** Per-domain CLAUDE_CONFIG_DIR / CODEX_HOME, so work and personal logins never mix. */
  agentConfig: (domain: string, agent: "claude" | "codex") =>
    join(aosHome(), "config", domain, agent),
  worktrees: () => join(aosHome(), "worktrees"),
};
