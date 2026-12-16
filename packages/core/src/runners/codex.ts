import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { loadProvider, type Provider, providerCost } from "../accounts.ts";
import { paths } from "../paths.ts";
import type { McpServerConfig } from "../tools.ts";
import { finishRun, parseJson, runLines } from "./process.ts";
import {
  clip,
  emptyResult,
  type Runner,
  type RunOptions,
  type RunResult,
  scrubEnv,
  short,
} from "./types.ts";

/** TOML inline value (undefined fields dropped); JSON strings and quoted keys are valid TOML. */
function toml(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(toml).join(", ")}]`;
  if (value && typeof value === "object") {
    const pairs = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${JSON.stringify(k)} = ${toml(v)}`);
    return `{${pairs.join(", ")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Codex config layer with the task's MCP servers, written to a 0600 file and loaded with
 * `-p <profile>`: server env and headers can hold secrets, so they never go on the command line.
 * Codex speaks stdio and streamable HTTP only, so SSE servers are left out.
 */
export function codexMcpProfile(servers: Record<string, McpServerConfig>): string | null {
  const out: Record<string, object> = {};
  for (const [name, s] of Object.entries(servers)) {
    if (!("url" in s)) out[name] = { command: s.command, args: s.args, env: s.env };
    else if (s.type === "http") out[name] = { url: s.url, http_headers: s.headers };
  }
  return Object.keys(out).length > 0 ? `mcp_servers = ${toml(out)}\n` : null;
}

/** The key a provider account's model server reads, set only in the agent's own environment. */
export const PROVIDER_KEY_VAR = "AOS_PROVIDER_KEY";

/** `-c` overrides that point Codex at a provider account's server and model. */
export function codexProviderArgs(provider: Provider | null): string[] {
  if (!provider) return [];
  const table = toml({
    name: "aos",
    base_url: provider.baseUrl,
    env_key: PROVIDER_KEY_VAR,
    wire_api: provider.wireApi,
  });
  return ["-c", 'model_provider="aos"', "-c", `model_providers.aos=${table}`, "-m", provider.model];
}

export function buildCodexArgs(
  prompt: string,
  cwd: string,
  readOnly = false,
  profile?: string,
  provider: Provider | null = null,
): string[] {
  return [
    "exec",
    "--json",
    "--sandbox",
    readOnly ? "read-only" : "workspace-write",
    ...codexProviderArgs(provider),
    ...(profile ? ["-p", profile] : []),
    "-C",
    cwd,
    prompt,
  ];
}

/** Run on the chosen login only: never a stray API key from the shell. */
export function buildCodexEnv(
  account: string,
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return {
    ...scrubEnv(env, ["OPENAI_API_KEY", "CODEX_API_KEY", PROVIDER_KEY_VAR]),
    CODEX_HOME: paths.account("codex", account),
  };
}

type Json = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" ? v : 0);

/** Apply one `codex exec --json` line to `result`. Unknown event types are ignored. */
export function parseCodexLine(
  line: string,
  result: RunResult,
  onEvent: RunOptions["onEvent"],
): void {
  const msg = parseJson(line);
  if (!msg) return;
  const item = (msg.item ?? {}) as Json;
  if (item.type === "web_search" || item.type === "mcp_tool_call") result.externalInput = true;
  if (
    msg.type === "item.completed" &&
    item.type === "agent_message" &&
    typeof item.text === "string"
  ) {
    result.summary = item.text;
    onEvent("agent", clip(item.text));
  } else if (msg.type === "item.started" && item.type === "command_execution") {
    onEvent("agent", `$ ${short(String(item.command ?? ""), 200)}`);
  } else if (msg.type === "turn.completed") {
    const usage = (msg.usage ?? {}) as Json;
    // input_tokens already includes cached_input_tokens.
    result.tokensIn += num(usage.input_tokens);
    result.tokensOut += num(usage.output_tokens);
    result.ok = true;
  } else if (msg.type === "turn.failed" || msg.type === "error") {
    const error = (msg.error ?? {}) as Json;
    result.ok = false;
    result.summary = String(error.message ?? msg.message ?? "codex error");
  }
}

export const codexRunner: Runner = {
  async run(opts) {
    // Codex reports tokens, not cost (it runs on your ChatGPT plan), so costUsd stays 0
    // unless a provider account says what its tokens cost.
    const result = emptyResult();
    const provider = loadProvider("codex", opts.account);
    const env: NodeJS.ProcessEnv = {
      ...buildCodexEnv(opts.account),
      ...(provider ? { [PROVIDER_KEY_VAR]: provider.key } : {}),
      ...opts.env,
    };
    const servers = opts.mcpConfig
      ? JSON.parse(readFileSync(opts.mcpConfig, "utf8")).mcpServers
      : {};
    const layer = codexMcpProfile(servers);
    const profile =
      layer && opts.mcpConfig ? `aos-${basename(opts.mcpConfig, ".mcp.json")}` : undefined;
    const layerFile = profile ? join(String(env.CODEX_HOME), `${profile}.config.toml`) : null;
    if (layerFile && layer) {
      writeFileSync(layerFile, layer, { mode: 0o600 });
      chmodSync(layerFile, 0o600);
    }
    try {
      const outcome = await runLines(
        "codex",
        buildCodexArgs(opts.prompt, opts.cwd, opts.readOnly, profile, provider),
        { cwd: opts.cwd, env, signal: opts.signal },
        (line) => parseCodexLine(line, result, opts.onEvent),
      );
      if (provider) result.costUsd = providerCost(provider, result.tokensIn, result.tokensOut);
      return finishRun(result, outcome);
    } finally {
      if (layerFile) rmSync(layerFile, { force: true });
    }
  },
};
