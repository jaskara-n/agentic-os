/** Plan helpers with no Node APIs, so the dashboard can use them in the browser too. */

/** The checklist items under "## Done when" in a plan. Empty = the plan can't be judged. */
export function doneWhen(plan: string | null): string[] {
  const section = (plan ?? "").split(/^## /m).find((s) => /^done when/i.test(s)) ?? "";
  const bullet = /^\s*(?:[-*]|\d+[.)])\s+(?:\[[ x]\]\s*)?/i;
  const items = section
    .split("\n")
    .slice(1)
    .filter((l) => bullet.test(l))
    .map((l) => l.replace(bullet, "").trim())
    .filter(Boolean);
  return [...new Set(items)];
}

/** The task's checklist: the project's "always" checks first, then the plan's own. */
export function checklist(plan: string | null, always: string[] = []): string[] {
  return [...new Set([...always, ...doneWhen(plan)])];
}
