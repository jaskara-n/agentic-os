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
  /**
   * One CLAUDE_CONFIG_DIR / CODEX_HOME per named login ("main", "team", ...): its own account,
   * history and settings. Log in once; any area, project or task can use it.
   */
  account: (agent: "claude" | "codex", name: string) => join(aosHome(), "accounts", agent, name),
  worktrees: () => join(aosHome(), "worktrees"),
  /** Screenshots a task kept as proof; they outlive its worktree. */
  proof: (taskId: string) => join(aosHome(), "proof", taskId),
  /** Images you pasted into a task's messages; its agent may read this folder. */
  uploads: (taskId: string) => join(aosHome(), "uploads", taskId),
};
