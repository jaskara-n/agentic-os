import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { AccountMap, AlwaysList, loadProject } from "./memory/project.ts";
import { aosHome, paths } from "./paths.ts";
import { type Agent, BROWSERS } from "./tasks/types.ts";

export const DEFAULT_ACCOUNT = "main";
export const ACCOUNT_NAME = /^[\w.-]+$/;

const AreaConfig = z.object({
  accounts: AccountMap.default({}),
  browser: z.enum(BROWSERS).optional(),
  always: AlwaysList,
});

/** The area's settings (domains/<area>/area.yaml); missing file = no settings. */
export function loadArea(domain: string): z.infer<typeof AreaConfig> {
  const file = join(paths.domain(domain), "area.yaml");
  if (!existsSync(file)) return { accounts: {}, always: [] };
  const parsed = AreaConfig.safeParse(parse(readFileSync(file, "utf8")) ?? {});
  if (!parsed.success) throw new Error(`Invalid ${file}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

export interface ResolvedAccount {
  name: string;
  /** Which setting chose it: the task, the project, the area or the default. */
  from: "task" | "project" | "area" | "default";
}

/** Narrowest wins: the task's choice, then the project's, then the area's, then "main". */
export function resolveAccount(task: {
  domain: string;
  project: string;
  agent: Agent;
  account?: string | null;
}): ResolvedAccount {
  if (task.account) return { name: task.account, from: "task" };
  const project = loadProject(task.domain, task.project).accounts[task.agent];
  if (project) return { name: project, from: "project" };
  const area = loadArea(task.domain).accounts[task.agent];
  if (area) return { name: area, from: "area" };
  return { name: DEFAULT_ACCOUNT, from: "default" };
}

/** Accounts that have a folder (were logged in or set up), sorted, "main" first. */
export function listAccounts(agent: Agent): string[] {
  const dir = join(aosHome(), "accounts", agent);
  const names = existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && ACCOUNT_NAME.test(d.name))
        .map((d) => d.name)
    : [];
  return [...new Set([DEFAULT_ACCOUNT, ...names.sort()])];
}

/** What every task here must prove: the area's list, then the project's, without repeats. */
export function alwaysChecks(domain: string, project: string): string[] {
  return [...new Set([...loadArea(domain).always, ...loadProject(domain, project).always])];
}

/**
 * An account that runs the agent against another model server instead of a login: GLM's
 * Claude-compatible API, a local Ollama, OpenRouter... Lives next to the login folders as
 * provider.yaml, with the key in provider.key (readable by you only).
 */
export const ProviderConfig = z.object({
  baseUrl: z.url(),
  model: z.string().min(1),
  /** Codex only: "chat" or "responses" (default: Codex's own). */
  wireApi: z.enum(["chat", "responses"]).optional(),
  /** USD per million tokens, so the usage estimate stays honest. Unknown = shown as $0. */
  price: z.object({ input: z.number().nonnegative(), output: z.number().nonnegative() }).optional(),
});
export type ProviderConfig = z.infer<typeof ProviderConfig>;
export type Provider = ProviderConfig & { key: string };

const PROVIDER_FILE = "provider.yaml";
const KEY_FILE = "provider.key";

/** The account's model server, or null for a normal login. */
export function loadProvider(agent: Agent, account: string): Provider | null {
  const dir = paths.account(agent, account);
  const file = join(dir, PROVIDER_FILE);
  if (!existsSync(file)) return null;
  const parsed = ProviderConfig.safeParse(parse(readFileSync(file, "utf8")) ?? {});
  if (!parsed.success) throw new Error(`Invalid ${file}: ${z.prettifyError(parsed.error)}`);
  const keyFile = join(dir, KEY_FILE);
  const key = existsSync(keyFile) ? readFileSync(keyFile, "utf8").trim() : "";
  return { ...parsed.data, key };
}

export function saveProvider(
  agent: Agent,
  account: string,
  config: ProviderConfig,
  key: string,
): void {
  if (!ACCOUNT_NAME.test(account))
    throw new Error("Account names: letters, digits, '.', '_' or '-'");
  const dir = paths.account(agent, account);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, PROVIDER_FILE), stringify(ProviderConfig.parse(config)));
  const keyFile = join(dir, KEY_FILE);
  writeFileSync(keyFile, `${key.trim()}\n`, { mode: 0o600 });
  chmodSync(keyFile, 0o600);
}

/** Usage estimate from token counts at the provider's own price. */
export function providerCost(provider: Provider, tokensIn: number, tokensOut: number): number {
  if (!provider.price) return 0;
  return (tokensIn * provider.price.input + tokensOut * provider.price.output) / 1_000_000;
}
