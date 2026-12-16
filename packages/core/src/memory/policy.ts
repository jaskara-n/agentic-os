import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { paths } from "../paths.ts";
import { commitMemory } from "./files.ts";

/** Where a memory suggestion came from. Only what the agent saw itself or you said is auto-saved. */
export const SOURCES = ["observed", "you", "external"] as const;
export type Source = (typeof SOURCES)[number];

const PolicyFile = z
  .object({
    /** Save low-risk suggestions without asking. Off at any level means off for everything below. */
    autoSave: z.boolean(),
    /** Longest suggestion (lines) that may be auto-saved. The smallest value across levels wins. */
    maxLines: z.number().int().min(1),
    /** Targets that may be auto-saved (`*` = any name). The narrowest level that sets it wins. */
    autoSaveTo: z.array(z.string()),
    /** Sources that may be auto-saved. The narrowest level that sets it wins. */
    autoSaveSources: z.array(z.enum(SOURCES)),
    /** Words that always send a suggestion to you. Lists from all levels add up. */
    alwaysReviewWords: z.array(z.string()),
  })
  .partial();
type PolicyFile = z.infer<typeof PolicyFile>;
export type MemoryPolicy = Required<PolicyFile>;

export const POLICY_FILE = "memory-policy.yaml";

export const DEFAULT_POLICY: MemoryPolicy = {
  autoSave: true,
  maxLines: 15,
  autoSaveTo: ["project/boot.md", "project/wiki/*"],
  autoSaveSources: ["observed", "you"],
  alwaysReviewWords: [
    "secret",
    "password",
    "token",
    "api key",
    "credential",
    "deploy",
    "production",
    "prod",
    "payment",
    "billing",
    "delete",
    "drop table",
    "force push",
    "migration",
  ],
};

function read(file: string): PolicyFile {
  if (!existsSync(file)) return {};
  const parsed = PolicyFile.safeParse(parse(readFileSync(file, "utf8")) ?? {});
  if (!parsed.success) throw new Error(`Invalid ${file}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Policy files from broad to narrow: core, area, project. */
export function policyFiles(domain: string, project: string): string[] {
  return [
    join(paths.core(), POLICY_FILE),
    join(paths.domain(domain), POLICY_FILE),
    join(paths.project(domain, project), POLICY_FILE),
  ];
}

/**
 * The project's effective policy. Safety settings take the stricter value (auto-save off anywhere
 * means off; smallest line limit; review words add up). Lists of what may be auto-saved take the
 * narrowest level that sets them, so a project can allow or restrict its own targets.
 */
export function loadPolicy(domain: string, project: string): MemoryPolicy {
  const policy = { ...DEFAULT_POLICY, alwaysReviewWords: [...DEFAULT_POLICY.alwaysReviewWords] };
  for (const layer of policyFiles(domain, project).map(read)) {
    if (layer.autoSave === false) policy.autoSave = false;
    if (layer.maxLines !== undefined) policy.maxLines = Math.min(policy.maxLines, layer.maxLines);
    if (layer.autoSaveTo) policy.autoSaveTo = layer.autoSaveTo;
    if (layer.autoSaveSources) policy.autoSaveSources = layer.autoSaveSources;
    if (layer.alwaysReviewWords) {
      policy.alwaysReviewWords = [
        ...new Set([...policy.alwaysReviewWords, ...layer.alwaysReviewWords]),
      ];
    }
  }
  return policy;
}

/** Turn auto-save on or off for one project (keeps the file's other settings). */
export function setProjectAutoSave(domain: string, project: string, on: boolean): void {
  const file = join(paths.project(domain, project), POLICY_FILE);
  writeFileSync(file, stringify({ ...read(file), autoSave: on }));
  commitMemory(file, `memory: auto-save ${on ? "on" : "off"} for ${project}`);
}

/** Starter policy written by `aos init`, with every setting explained. */
export const POLICY_YAML = `# What agents may add to memory without asking you.
# Same file can go in domains/<area>/ or a project folder to change it there.
# Safety wins: auto-save off anywhere = off below it; smallest maxLines wins; review words add up.

autoSave: true
maxLines: 15

# Targets: project/boot.md, project/index.md, project/wiki/<topic>.md, project/decisions/<name>.md,
# area/shared/<topic>.md, area/domain.md, you/you.md   (* = anything, e.g. project/* = every project file)
autoSaveTo:
  - project/boot.md
  - project/wiki/*

# observed = the agent saw it happen in the task; you = you said it; external = web, docs, issues
autoSaveSources: [observed, you]

alwaysReviewWords: [${DEFAULT_POLICY.alwaysReviewWords.join(", ")}]
`;
