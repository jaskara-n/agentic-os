import { paths } from "../paths.ts";
import { finishRun, parseJson, runLines } from "./process.ts";
import {
  emptyResult,
  type Runner,
  type RunOptions,
  type RunResult,
  scrubEnv,
  short,
} from "./types.ts";

export function buildClaudeArgs(
  prompt: string,
  readOnly = false,
  mcpConfig?: string | null,
): string[] {
  return [
    "-p",
    prompt,
    "--output-format",
    "stream-json",
    "--verbose",
    // Only our per-domain config: repo-local settings and hooks are ignored.
    "--setting-sources",
    "user",
    // Only the task's MCP servers, never ones from the repo or user config.
    ...(mcpConfig ? ["--mcp-config", mcpConfig] : []),
    "--strict-mcp-config",
    "--permission-mode",
    readOnly ? "plan" : "acceptEdits",
  ];
}

/** Run on the domain's login only: never a stray API key from the shell. */
export function buildClaudeEnv(
  domain: string,
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return {
    ...scrubEnv(env, ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]),
    CLAUDE_CONFIG_DIR: paths.agentConfig(domain, "claude"),
  };
}

type Json = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" ? v : 0);

/** Apply one stream-json line to `result`, reporting assistant activity via `onEvent`. */
export function parseClaudeLine(
  line: string,
  result: RunResult,
  onEvent: RunOptions["onEvent"],
): void {
  const msg = parseJson(line);
  if (msg?.type === "assistant") {
    const content = (msg.message as Json | undefined)?.content;
    for (const block of Array.isArray(content) ? (content as Json[]) : []) {
      if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        onEvent("agent", short(block.text));
      } else if (block.type === "tool_use" && typeof block.name === "string") {
        onEvent("agent", `tool: ${block.name}`);
      }
    }
  } else if (msg?.type === "result") {
    const usage = (msg.usage ?? {}) as Json;
    result.ok = msg.subtype === "success" && msg.is_error !== true;
    result.summary = typeof msg.result === "string" ? msg.result : String(msg.subtype ?? "");
    result.costUsd = num(msg.total_cost_usd);
    result.tokensIn =
      num(usage.input_tokens) +
      num(usage.cache_read_input_tokens) +
      num(usage.cache_creation_input_tokens);
    result.tokensOut = num(usage.output_tokens);
  }
}

export const claudeRunner: Runner = {
  async run(opts) {
    const result = emptyResult();
    const outcome = await runLines(
      "claude",
      buildClaudeArgs(opts.prompt, opts.readOnly, opts.mcpConfig),
      { cwd: opts.cwd, env: buildClaudeEnv(opts.domain), signal: opts.signal },
      (line) => parseClaudeLine(line, result, opts.onEvent),
    );
    return finishRun(result, outcome);
  },
};
