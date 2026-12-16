import type { Agent, EventType } from "../tasks/types.ts";

export interface RunOptions {
  prompt: string;
  cwd: string;
  /** Login to run on (an account folder under accounts/<agent>/). */
  account: string;
  /** Claude-format MCP config file (`{ mcpServers }`) with the task's servers, if any. */
  mcpConfig?: string | null;
  /** Plan-only run: the agent may read but not change anything. */
  readOnly?: boolean;
  /** Extra environment for the agent, e.g. the PORT its app should use. */
  env?: Record<string, string>;
  /** Let Claude drive your own Chrome (Claude in Chrome). */
  chrome?: boolean;
  /** Websites commands may reach from the sandbox; everything else stays blocked. */
  allowedSites?: string[];
  /** Claude models (aliases) for the lead agent and the helpers it starts. */
  model?: string;
  helperModel?: string;
  /** Extra folders the agent may read, e.g. images you pasted. */
  dirs?: string[];
  /** Continue this earlier session (Claude): the agent keeps everything it did. */
  resume?: string;
  /** Asked after each finished action: true pauses the run there, so a message can go in. */
  pauseWanted?: () => boolean;
  signal?: AbortSignal;
  onEvent: (type: EventType, message: string) => void;
}

export interface RunResult {
  ok: boolean;
  /** The agent's final message (or the error). */
  summary: string;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  /** The agent read the web or used an outside tool (MCP), so what it says may be poisoned. */
  externalInput?: boolean;
  /** The agent's session, to continue it later (Claude). */
  sessionId?: string;
  /** Paused at a safe point because pauseWanted asked to: not finished, not failed. */
  paused?: boolean;
}

/**
 * Claude tools that bring in outside content. That includes the task's own browser: its origin
 * limit is not a security boundary (redirects get through), and the app may show outside data.
 */
export function isExternalTool(name: string): boolean {
  return name === "WebFetch" || name === "WebSearch" || name.startsWith("mcp__");
}

export interface Runner {
  run(opts: RunOptions): Promise<RunResult>;
}

export type Runners = Record<Agent, Runner>;

export function emptyResult(): RunResult {
  return { ok: false, summary: "", costUsd: 0, tokensIn: 0, tokensOut: 0 };
}

/** Agent prose for the activity log: line breaks kept (it's markdown), capped in length. */
export function clip(text: string, max = 2000): string {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

export function short(text: string, max = 300): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Copy of `env` without the given keys. */
export function scrubEnv(env: NodeJS.ProcessEnv, remove: string[]): NodeJS.ProcessEnv {
  const out = { ...env };
  for (const key of remove) delete out[key];
  return out;
}
