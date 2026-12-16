/** Contracts the dashboard reads for the Tools, Settings, Evals and Context pages. */
import type { Agent } from "./tasks/types.ts";

export { previewContext } from "./scope.ts";
export { evalHistory, systemStatus } from "./status.ts";
export {
  createSkill,
  listMcpServers,
  listSkills,
  removeMcpServer,
  removeSkill,
  SKILL_NAME,
  saveMcpServer,
} from "./tools.ts";

/** A scope in the memory hierarchy: "core", "<domain>" or "<domain>/<project>". */
export type Scope = string;

export interface SkillInfo {
  scope: Scope;
  name: string;
  description: string;
  /** Path relative to AOS_HOME of the SKILL.md file (editable in the Memory page). */
  path: string;
}

export interface McpServerInfo {
  scope: Scope;
  name: string;
  /** Claude-style server entry: { command, args?, env? } or { type: "http", url }. */
  config: Record<string, unknown>;
}

export interface WorkerInfo {
  id: string;
  host: string;
  startedAt: string;
  lastSeen: string;
  running: number;
  /** lastSeen within the last 30s. */
  online: boolean;
}

export interface LoginInfo {
  agent: Agent;
  /** Login name, e.g. "main" or "team". */
  account: string;
  configDir: string;
  loggedIn: boolean;
  /** Email the login is signed in with, when known. */
  email?: string;
  /** Command to run to log in, e.g. "npm run aos -- login claude team". */
  loginCommand: string;
  /** Projects and areas that use this login. */
  usedBy: string[];
}

export interface SystemStatus {
  home: string;
  workers: WorkerInfo[];
  logins: LoginInfo[];
  telegram: { configured: boolean };
  memoryIssues: number;
}

export interface EvalRunInfo {
  name: string;
  startedAt: string;
  runs: number;
  passed: number;
  /** pass^k: every run passed. */
  allPassed: boolean;
  costUsd: number;
}

export interface ScopeLayer {
  /** "core" | "you" | "domain" | "shared" | "project" | "area" */
  level: "core" | "you" | "domain" | "shared" | "project" | "area";
  scope: Scope;
  /** How the agent gets it. */
  loading: "always" | "on-demand" | "by-path";
  /** Memory files at this layer, relative to AOS_HOME, with line counts. */
  files: { path: string; lines: number }[];
}

export interface ContextPreview {
  domain: string;
  project: string;
  layers: ScopeLayer[];
  skills: SkillInfo[];
  mcpServers: McpServerInfo[];
  /** Lines in `alwaysLoadedText`: core + you + domain + project index, with source headers and memory pointers. */
  alwaysLoadedLines: number;
  /** The exact always-loaded text the agent will receive, in order. */
  alwaysLoadedText: string;
}
