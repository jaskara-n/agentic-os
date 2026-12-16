import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { listAccounts, loadArea, resolveAccount } from "./accounts.ts";
import { lintMemory } from "./memory/lint.ts";
import { listDomains, listProjects, loadProject } from "./memory/project.ts";
import { telegramConfig } from "./notify/telegram.ts";
import { aosHome, paths } from "./paths.ts";
import type { EvalRunInfo, LoginInfo, SystemStatus } from "./system.ts";
import type { TaskStore } from "./tasks/store.ts";
import { AGENTS, type Agent } from "./tasks/types.ts";

/**
 * Heuristic, from files only (no CLI calls, no keychain): Claude is logged in when its config dir
 * has `.credentials.json` (Linux, or file-based auth) or a `.claude.json` with an `oauthAccount`
 * (written on login; on macOS the token itself is in the keychain). Codex: `auth.json` in CODEX_HOME.
 */
export function isLoggedIn(agent: Agent, configDir: string): boolean {
  // A provider account has a key instead of a login.
  if (existsSync(join(configDir, "provider.yaml")))
    return existsSync(join(configDir, "provider.key"));
  if (agent === "codex") return existsSync(join(configDir, "auth.json"));
  if (existsSync(join(configDir, ".credentials.json"))) return true;
  try {
    return Boolean(JSON.parse(readFileSync(join(configDir, ".claude.json"), "utf8")).oauthAccount);
  } catch {
    return false;
  }
}

/** The email a login is signed in with, when the agent's files record it. */
export function accountEmail(agent: Agent, configDir: string): string | undefined {
  try {
    if (agent === "claude") {
      const email = JSON.parse(readFileSync(join(configDir, ".claude.json"), "utf8")).oauthAccount
        ?.emailAddress;
      return typeof email === "string" ? email : undefined;
    }
    const idToken = JSON.parse(readFileSync(join(configDir, "auth.json"), "utf8")).tokens?.id_token;
    if (typeof idToken !== "string") return undefined;
    const claims = JSON.parse(
      Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8"),
    );
    return typeof claims.email === "string" ? claims.email : undefined;
  } catch {
    return undefined;
  }
}

export function systemStatus(store: TaskStore): SystemStatus {
  return {
    home: aosHome(),
    workers: store.listWorkers(),
    logins: accountLogins(),
    telegram: { configured: telegramConfig() !== undefined },
    memoryIssues: lintMemory().length,
  };
}

/** Most recent eval runs, newest first (persisted when `runEvals` runs). */
export function evalHistory(store: TaskStore): EvalRunInfo[] {
  return store.evalRuns();
}

/**
 * Every login that exists or is needed: the ones you set up, plus any a project or area points
 * at (and each project's default agent). `usedBy` says where each one is used.
 */
export function accountLogins(): LoginInfo[] {
  const usedBy = new Map<string, Set<string>>();
  const use = (agent: Agent, account: string, by?: string) => {
    const key = `${agent}/${account}`;
    const set = usedBy.get(key) ?? new Set<string>();
    if (by) set.add(by);
    usedBy.set(key, set);
  };
  for (const agent of AGENTS) {
    for (const account of listAccounts(agent)) {
      if (account !== "main" || existsSync(paths.account(agent, account))) use(agent, account);
    }
  }
  for (const domain of listDomains()) {
    try {
      for (const [agent, account] of Object.entries(loadArea(domain).accounts)) {
        use(agent as Agent, account, `${domain} area`);
      }
    } catch {}
    for (const project of listProjects(domain)) {
      try {
        const config = loadProject(domain, project);
        for (const agent of AGENTS) {
          const chosen = resolveAccount({ domain, project, agent });
          if (agent === config.agent || chosen.from !== "default") use(agent, chosen.name, project);
        }
      } catch {}
    }
  }
  return [...usedBy.entries()].map(([key, by]) => {
    const [agent, account] = key.split("/") as [Agent, string];
    const configDir = paths.account(agent, account);
    return {
      agent,
      account,
      configDir,
      loggedIn: isLoggedIn(agent, configDir),
      email: accountEmail(agent, configDir),
      loginCommand: `npm run aos -- login ${agent}${account === "main" ? "" : ` ${account}`}`,
      usedBy: [...by].sort(),
    };
  });
}
