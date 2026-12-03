import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lintMemory } from "./memory/lint.ts";
import { listDomains } from "./memory/project.ts";
import { telegramConfig } from "./notify/telegram.ts";
import { aosHome, paths } from "./paths.ts";
import type { EvalRunInfo, SystemStatus } from "./system.ts";
import type { TaskStore } from "./tasks/store.ts";
import { AGENTS, type Agent } from "./tasks/types.ts";

/**
 * Heuristic, from files only (no CLI calls, no keychain): Claude is logged in when its config dir
 * has `.credentials.json` (Linux, or file-based auth) or a `.claude.json` with an `oauthAccount`
 * (written on login; on macOS the token itself is in the keychain). Codex: `auth.json` in CODEX_HOME.
 */
export function isLoggedIn(agent: Agent, configDir: string): boolean {
  if (agent === "codex") return existsSync(join(configDir, "auth.json"));
  if (existsSync(join(configDir, ".credentials.json"))) return true;
  try {
    return Boolean(JSON.parse(readFileSync(join(configDir, ".claude.json"), "utf8")).oauthAccount);
  } catch {
    return false;
  }
}

export function systemStatus(store: TaskStore): SystemStatus {
  return {
    home: aosHome(),
    workers: store.listWorkers(),
    logins: listDomains().flatMap((domain) =>
      AGENTS.map((agent) => {
        const configDir = paths.agentConfig(domain, agent);
        return {
          domain,
          agent,
          configDir,
          loggedIn: isLoggedIn(agent, configDir),
          loginCommand: `npm run aos -- login ${domain} ${agent}`,
        };
      }),
    ),
    telegram: { configured: telegramConfig() !== undefined },
    memoryIssues: lintMemory().length,
  };
}

/** Most recent eval runs, newest first (persisted when `runEvals` runs). */
export function evalHistory(store: TaskStore): EvalRunInfo[] {
  return store.evalRuns();
}
