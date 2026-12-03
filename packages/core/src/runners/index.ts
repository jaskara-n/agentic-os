import { claudeRunner } from "./claude.ts";
import { codexRunner } from "./codex.ts";
import type { Runners } from "./types.ts";

export const defaultRunners: Runners = { claude: claudeRunner, codex: codexRunner };
