import type { Agent, EventType } from "../tasks/types.ts";

export interface RunOptions {
  prompt: string;
  cwd: string;
  domain: string;
  /** Claude-format MCP config file (`{ mcpServers }`) with the task's servers, if any. */
  mcpConfig?: string | null;
  /** Plan-only run: the agent may read but not change anything. */
  readOnly?: boolean;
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
}

export interface Runner {
  run(opts: RunOptions): Promise<RunResult>;
}

export type Runners = Record<Agent, Runner>;

export function emptyResult(): RunResult {
  return { ok: false, summary: "", costUsd: 0, tokensIn: 0, tokensOut: 0 };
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
