/** Browser-safe exports (no Node APIs): types, status constants and memory caps. */
export { ALWAYS_LOADED_MAX, capFor, countLines } from "./memory/caps.ts";
export type { DayMetrics, GroupMetrics, Metrics } from "./metrics.ts";
export { checklist, doneWhen } from "./plan.ts";
export * from "./tasks/types.ts";
