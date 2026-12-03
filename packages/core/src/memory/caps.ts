/** Line limits for memory files. Always-loaded files are small because they cost tokens every turn. */
export const ALWAYS_LOADED_MAX = 200;
const DEFAULT_MAX = 200;
const CAPS: [RegExp, number][] = [
  [/^core\/core\.md$/, 40],
  [/^core\/you\.md$/, 50],
  [/^domains\/[^/]+\/domain\.md$/, 30],
  [/^domains\/[^/]+\/projects\/[^/]+\/index\.md$/, 100],
];

/** Line cap for a memory file path (relative to AOS_HOME), or null if it isn't markdown. */
export function capFor(path: string): number | null {
  if (!path.endsWith(".md")) return null;
  return CAPS.find(([re]) => re.test(path))?.[1] ?? DEFAULT_MAX;
}

export function countLines(text: string): number {
  if (text === "") return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}
