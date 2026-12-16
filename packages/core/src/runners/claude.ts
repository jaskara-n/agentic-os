import { loadProvider, type Provider, providerCost } from "../accounts.ts";
import { paths } from "../paths.ts";
import { finishRun, parseJson, runLines } from "./process.ts";
import {
  clip,
  emptyResult,
  isExternalTool,
  type Runner,
  type RunOptions,
  type RunResult,
  scrubEnv,
} from "./types.ts";

export function buildClaudeArgs(
  prompt: string,
  readOnly = false,
  mcpConfig?: string | null,
  chrome = false,
  allowedSites: string[] = [],
  model?: string,
  resume?: string,
  dirs: string[] = [],
): string[] {
  return [
    "-p",
    prompt,
    ...(resume ? ["--resume", resume] : []),
    ...(model ? ["--model", model] : []),
    ...dirs.flatMap((dir) => ["--add-dir", dir]),
    "--output-format",
    "stream-json",
    "--verbose",
    // Only the account's config: repo-local settings and hooks are ignored.
    "--setting-sources",
    "user",
    // Only the task's MCP servers, never ones from the repo or user config.
    ...(mcpConfig ? ["--mcp-config", mcpConfig] : []),
    "--strict-mcp-config",
    ...(chrome ? ["--chrome"] : []),
    // The project's allowed websites, added to the sandbox for this run only.
    ...(allowedSites.length > 0
      ? ["--settings", JSON.stringify({ sandbox: { network: { allowedDomains: allowedSites } } })]
      : []),
    "--permission-mode",
    readOnly ? "plan" : "acceptEdits",
  ];
}

const MODEL_VARS = [
  "ANTHROPIC_MODEL",
  "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "ANTHROPIC_DEFAULT_SONNET_MODEL",
  "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  "ANTHROPIC_SMALL_FAST_MODEL",
  "CLAUDE_CODE_SUBAGENT_MODEL",
];

/**
 * Run on the chosen account only: never a stray API key or model server from the shell. A
 * provider account points Claude Code at its own server and model, with its own key.
 */
export function buildClaudeEnv(
  account: string,
  env: NodeJS.ProcessEnv = process.env,
  provider: Provider | null = loadProvider("claude", account),
): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {
    ...scrubEnv(env, [
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
      "ANTHROPIC_BASE_URL",
      ...MODEL_VARS,
    ]),
    CLAUDE_CONFIG_DIR: paths.account("claude", account),
  };
  if (provider) {
    out.ANTHROPIC_BASE_URL = provider.baseUrl;
    out.ANTHROPIC_AUTH_TOKEN = provider.key;
    for (const name of MODEL_VARS) out[name] = provider.model;
  }
  return out;
}

type Json = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" ? v : 0);

/** Claude Code's subagent tool: "Agent" now, "Task" in older versions. */
const SUBAGENT_TOOLS = new Set(["Agent", "Task"]);

/** A helper's label from its tool call: its description, else its type. */
function helperLabel(input: unknown): string {
  const i = (input ?? {}) as Json;
  if (typeof i.description === "string" && i.description.trim()) return i.description.trim();
  if (typeof i.subagent_type === "string" && i.subagent_type) return i.subagent_type;
  return "helper";
}

/**
 * Apply one stream-json line to `result`, reporting assistant activity via `onEvent`. Pass the
 * same `helpers` map for every line of a run, so a subagent's lines are labelled with its name.
 */
export function parseClaudeLine(
  line: string,
  result: RunResult,
  onEvent: RunOptions["onEvent"],
  helpers: Map<string, string> = new Map(),
): void {
  const msg = parseJson(line);
  if (typeof msg?.session_id === "string" && !result.sessionId) result.sessionId = msg.session_id;
  if (msg?.type === "assistant") {
    const parent = typeof msg.parent_tool_use_id === "string" ? msg.parent_tool_use_id : null;
    const prefix = parent ? `[${helpers.get(parent) ?? "helper"}] ` : "";
    const content = (msg.message as Json | undefined)?.content;
    for (const block of Array.isArray(content) ? (content as Json[]) : []) {
      if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        onEvent("agent", clip(prefix + block.text));
      } else if (block.type === "tool_use" && typeof block.name === "string") {
        if (SUBAGENT_TOOLS.has(block.name)) {
          const label = helperLabel(block.input);
          if (typeof block.id === "string") helpers.set(block.id, label);
          onEvent("agent", `${prefix}started helper: ${label}`);
        } else {
          onEvent("agent", `${prefix}tool: ${block.name}`);
        }
        if (isExternalTool(block.name)) result.externalInput = true;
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
    const provider = loadProvider("claude", opts.account);
    const helpers = new Map<string, string>();
    // The lead's actions still running: pausing is safe only when none are.
    const pending = new Set<string>();
    const pause = new AbortController();
    let paused = false;
    const stop = () => pause.abort();
    opts.signal?.addEventListener("abort", stop, { once: true });
    const outcome = await runLines(
      "claude",
      buildClaudeArgs(
        opts.prompt,
        opts.readOnly,
        opts.mcpConfig,
        opts.chrome,
        opts.allowedSites,
        provider ? undefined : opts.model,
        opts.resume,
        opts.dirs,
      ),
      {
        cwd: opts.cwd,
        env: {
          ...buildClaudeEnv(opts.account, process.env, provider),
          // Helpers (subagents) run on their own, usually cheaper, model.
          ...(opts.helperModel && !provider
            ? { CLAUDE_CODE_SUBAGENT_MODEL: opts.helperModel }
            : {}),
          ...opts.env,
        },
        signal: pause.signal,
      },
      (line) => {
        parseClaudeLine(line, result, opts.onEvent, helpers);
        const msg = parseJson(line);
        if (!msg || msg.parent_tool_use_id) return;
        const content = (msg.message as Json | undefined)?.content;
        for (const block of Array.isArray(content) ? (content as Json[]) : []) {
          if (block.type === "tool_use" && typeof block.id === "string") pending.add(block.id);
          if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
            pending.delete(block.tool_use_id);
          }
        }
        // Right after its actions finish, before it starts the next: nothing is half done.
        if (msg.type === "user" && pending.size === 0 && !paused && opts.pauseWanted?.()) {
          paused = true;
          pause.abort();
        }
      },
    );
    opts.signal?.removeEventListener("abort", stop);
    if (paused && !opts.signal?.aborted) {
      return { ...result, ok: false, paused: true, summary: "paused for your message" };
    }
    // Claude Code prices tokens as Anthropic's; another server has its own price.
    if (provider) result.costUsd = providerCost(provider, result.tokensIn, result.tokensOut);
    return finishRun(result, outcome);
  },
};
