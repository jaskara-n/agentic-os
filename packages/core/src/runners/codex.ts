import { readFileSync } from "node:fs";
import { paths } from "../paths.ts";
import type { McpServerConfig } from "../tools.ts";
import { finishRun, parseJson, runLines } from "./process.ts";
import {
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
 * `-c mcp_servers={...}` for Codex from Claude-format servers. Codex speaks stdio and streamable
 * HTTP only, so SSE servers are left out.
 */
export function codexMcpOverride(servers: Record<string, McpServerConfig>): string[] {
  const out: Record<string, object> = {};
  for (const [name, s] of Object.entries(servers)) {
    if (!("url" in s)) out[name] = { command: s.command, args: s.args, env: s.env };
    else if (s.type === "http") out[name] = { url: s.url, http_headers: s.headers };
  }
  return Object.keys(out).length > 0 ? ["-c", `mcp_servers=${toml(out)}`] : [];
}

export function buildCodexArgs(
  prompt: string,
  cwd: string,
  readOnly = false,
  mcpServers: Record<string, McpServerConfig> = {},
): string[] {
  return [
    "exec",
    "--json",
    "--sandbox",
    readOnly ? "read-only" : "workspace-write",
    ...codexMcpOverride(mcpServers),
    "-C",
    cwd,
    prompt,
  ];
}

/** Run on the domain's login only: never a stray API key from the shell. */
export function buildCodexEnv(
  domain: string,
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return {
    ...scrubEnv(env, ["OPENAI_API_KEY", "CODEX_API_KEY"]),
    CODEX_HOME: paths.agentConfig(domain, "codex"),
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
  if (
    msg.type === "item.completed" &&
    item.type === "agent_message" &&
    typeof item.text === "string"
  ) {
    result.summary = item.text;
    onEvent("agent", short(item.text));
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
    // Codex reports tokens, not cost (it runs on your ChatGPT plan), so costUsd stays 0.
    const result = emptyResult();
    const servers = opts.mcpConfig
      ? JSON.parse(readFileSync(opts.mcpConfig, "utf8")).mcpServers
      : undefined;
    const outcome = await runLines(
      "codex",
      buildCodexArgs(opts.prompt, opts.cwd, opts.readOnly, servers),
      { cwd: opts.cwd, env: buildCodexEnv(opts.domain), signal: opts.signal },
      (line) => parseCodexLine(line, result, opts.onEvent),
    );
    return finishRun(result, outcome);
  },
};
