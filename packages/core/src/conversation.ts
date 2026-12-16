import type { ProposalDraft } from "./memory/proposals.ts";
import {
  type Message,
  MODELS,
  QUEUE_HOW,
  type SuggestedTask,
  type TaskKind,
  type Wrap,
} from "./tasks/types.ts";

/**
 * Conversations: chat, product interview and design interview. They go in rounds (the agent
 * replies, you answer, repeat) and never change code. At any point you can ask one to write
 * something: the product spec, the system design or notes (memory suggestions for you to
 * approve), or a list of build tasks to pick from.
 */
export type ConversationKind = Exclude<TaskKind, "build">;

export const isConversation = (kind: TaskKind): kind is ConversationKind => kind !== "build";

export const SPEC_FILE = "wiki/product.md";
export const DESIGN_FILE = "wiki/architecture.md";

/** What each conversation is for, and what it writes when you're done. */
const ROLES: Record<ConversationKind, { aim: string; wrap: Wrap | null; how: string }> = {
  chat: {
    aim: "Think this through with the person, like a sharp colleague at a whiteboard.",
    wrap: null,
    how: [
      "Give concrete options with their trade-offs, say which you'd pick and why, and push back when something looks wrong.",
      "Ask at most 3 questions, only ones that change the answer.",
    ].join(" "),
  },
  interview: {
    aim: "Interview the person until the product spec (who it's for, the main user flows, what good looks like, what is out of scope) can be written with no open decisions.",
    wrap: "spec",
    how: "",
  },
  design: {
    aim: "Interview the person until the system design (the main parts and how they talk, where data lives, what runs where, outside services, what must never break, limits on cost or speed) can be written with no open decisions.",
    wrap: "design",
    how: "",
  },
};

/** How an interview asks: only what's decidable now, facts researched rather than asked. */
const GRILL = [
  "Facts are your job: read the code and the memory, and look things up, instead of asking what you can find out. Decisions are theirs: product trade-offs, scope, risk, order.",
  "Ask only questions that can be decided now: never one whose answer depends on an unanswered one. At most 5 per round, numbered, most important first, one line each, each with your suggested answer in brackets.",
  "Build on their earlier answers; don't ask again what they settled.",
  "When nothing important is open, say so in one line and tell them to press Write.",
].join("\n");

/** The kind's default thing to write: what its main button does. */
export const defaultWrap = (kind: ConversationKind): Wrap | null => ROLES[kind].wrap;

export function transcript(messages: Pick<Message, "role" | "text">[]): string {
  return messages
    .map((m) => `${m.role === "you" ? "**You:**" : "**Agent:**"}\n${m.text.trim()}`)
    .join("\n\n");
}

export interface ConversationInput {
  kind: ConversationKind;
  goal: string;
  messages: Pick<Message, "role" | "text">[];
  /** Compiled project memory. */
  context: string | null;
  /** The current product spec and system design, when they exist. */
  spec: string | null;
  design: string | null;
}

function shared({ goal, context, spec, design, messages }: ConversationInput): string[] {
  return [
    context ? `# Project context\n\n${context.trim()}` : "",
    spec ? `# Current ${SPEC_FILE}\n\n${spec.trim()}` : "",
    design ? `# Current ${DESIGN_FILE}\n\n${design.trim()}` : "",
    `# What they want to talk about\n\n${goal.trim()}`,
    messages.length > 0 ? `# The conversation so far\n\n${transcript(messages)}` : "",
  ];
}

/** One round: the agent's next reply in the conversation. */
export function turnPrompt(input: ConversationInput): string {
  const role = ROLES[input.kind];
  return [
    ...shared(input),
    `# Your turn\n\n${role.aim}`,
    input.kind === "chat" ? role.how : GRILL,
    "Do not change any files. Reply with only your message to them: plain words, short paragraphs or lists, no preamble.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const WRITE: Record<Wrap, string> = {
  spec: [
    `Write the product spec (${SPEC_FILE}). Reply with only markdown, at most 40 lines, with these headings:`,
    "# Who it's for\n# Main user flows (numbered, each a few steps)\n# Quality bar\n# Constraints (deadlines, required tools or platforms, budget; leave out if none)\n# Not doing (yet)",
  ].join("\n\n"),
  design: [
    `Write the system design (${DESIGN_FILE}). Reply with only markdown, in this order:`,
    "1. `# System design`: 3 to 6 lines on how it works.",
    "2. One ```mermaid flowchart of the parts (apps, services, data stores, outside services) and how they connect, at most 20 boxes, every arrow labelled with what flows.",
    "3. If it helps, one ```mermaid sequenceDiagram of the main user flow, at most 12 steps.",
    '4. `# Rules`: up to 5 lines of what must hold (e.g. "payments only go through the API").',
    "5. For each choice they made or confirmed, a section `## Decision: <short-name>` with 4 lines: Context, Decision, Why, Trade-off.",
    "Keep diagrams simple and true to the code and the conversation.",
  ].join("\n"),
  notes: [
    "Write notes from this conversation. Reply with only markdown, at most 30 lines:",
    "# <a short title>\n## Decided\n## Still open\n## Ideas",
    "Leave out a section with nothing in it.",
  ].join("\n\n"),
  tasks: [
    "Plan the next build work as agent sessions. A session is one agent working through its steps in order, with one review at the end; each step is a real piece of work with something to show, and small changes fold into the step they belong to.",
    "Group steps into one session when they share the same code path or setup, so one agent keeps the context. Give a step a session of its own when it is risky (money, security, data loss) or big enough to review alone. Keep sessions that touch different parts of the code separate, so they can run side by side. Usually 2 to 5 sessions.",
    "`after` lists the numbers (counting from 1) of earlier sessions whose code a session needs; leave it out only when the session can be built on the code as it is today. If the repo is empty, session 1 sets up the project and every other session comes after it.",
    'Pick a model per session: "opus" for hard or risky work (money, security, tricky logic, big design), "sonnet" for most building, "haiku" only for tiny mechanical changes. Then suggest how to run the list: "sessions" (one agent per session), "together" (one agent does it all: few, small, tightly linked steps) or "separate" (one agent per step: steps big and independent enough to review alone).',
    'Reply with only a ```json block: {"how": "sessions", "howWhy": "one line", "sessions": [{"title": "Core demo", "why": "one line: why these steps belong together", "model": "sonnet", "modelWhy": "a few words", "after": [], "tasks": [{"title": "...", "goal": "..."}]}]}. Each goal says what to build in plain words and ends with a "## Done when" checklist of 2 to 5 lines that can be checked.',
  ].join("\n\n"),
};

/** The run that writes what you asked for, from the whole conversation. */
export function writePrompt(input: ConversationInput, wrap: Wrap): string {
  return [
    ...shared(input),
    `# Task\n\n${WRITE[wrap]}`,
    "Do not change any files. Use their words. Don't add anything they didn't say or confirm; leave a part out rather than guess.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50) || "notes";

/** The memory file a write produces, relative to the project. */
export function wrapFile(wrap: Exclude<Wrap, "tasks">, reply: string, today: string): string {
  if (wrap === "spec") return SPEC_FILE;
  if (wrap === "design") return DESIGN_FILE;
  const title = /^#\s+(.+)$/m.exec(reply)?.[1] ?? "notes";
  return `notes/${today}-${slug(title)}.md`;
}

/**
 * Turn a written reply into memory suggestions: the file itself (a rewrite when it exists), plus
 * one decision file per `## Decision: <name>` section of a design.
 */
export function writeDrafts(
  wrap: Exclude<Wrap, "tasks">,
  reply: string,
  exists: boolean,
  today: string = new Date().toISOString().slice(0, 10),
): ProposalDraft[] {
  const [main = "", ...decisions] = reply.split(/^## Decision:\s*/m);
  const drafts: ProposalDraft[] = [
    {
      target: `project/${wrapFile(wrap, reply, today)}`,
      kind: "decision",
      source: "you",
      reason: "Written from your conversation",
      content: (wrap === "design" ? main : reply).trim(),
      replace: exists,
    },
  ];
  if (wrap !== "design") return drafts;
  for (const block of decisions) {
    const [name = "", ...body] = block.split("\n");
    if (!name.trim() || !body.join("").trim()) continue;
    drafts.push({
      target: `project/decisions/${today}-${slug(name)}.md`,
      kind: "decision",
      source: "you",
      reason: "A decision from your design conversation",
      content: `# ${name.trim()}\n\n${body.join("\n").trim()}`,
    });
  }
  return drafts;
}

/** Text trimmed to a length, or undefined when it isn't text. */
const str = (v: unknown, max: number) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;

/**
 * The task list in a "Plan tasks" reply; [] when there is none to read. Reads sessions
 * (`{"sessions": [{title, why, after, tasks}]}`), or a plain array of tasks with `after`.
 */
export function parseTasks(reply: string): SuggestedTask[] {
  const block = /```(?:json)?\s*\n([\s\S]*?)```/.exec(reply)?.[1] ?? reply;
  let data: unknown;
  try {
    data = JSON.parse(block);
  } catch {
    return [];
  }
  const plan = data as { sessions?: unknown; how?: unknown; howWhy?: unknown };
  if (Array.isArray(plan?.sessions)) {
    const how = QUEUE_HOW.find((h) => h === plan.how);
    const howWhy = str(plan.howWhy, 200);
    return parseSessions(plan.sessions).map((t) => ({
      ...t,
      ...(how ? { how } : {}),
      ...(how && howWhy ? { howWhy } : {}),
    }));
  }
  if (!Array.isArray(data)) return [];
  return data
    .filter(
      (t): t is SuggestedTask =>
        typeof t?.title === "string" && typeof t?.goal === "string" && t.title.trim() !== "",
    )
    .slice(0, 12)
    .map((t, i) => {
      // The planner numbers tasks from 1; keep only earlier tasks, as 0-based positions.
      const after = (Array.isArray(t.after) ? t.after : [])
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= i)
        .map((n) => n - 1);
      return {
        title: t.title.trim().slice(0, 120),
        goal: t.goal.trim(),
        ...(after.length > 0 ? { after: [...new Set(after)] } : {}),
      };
    });
}

/** Sessions flattened into steps. A session after another waits for that session's last step. */
function parseSessions(sessions: unknown[]): SuggestedTask[] {
  const out: SuggestedTask[] = [];
  const lastStep: number[] = [];
  sessions.slice(0, 8).forEach((raw, s) => {
    const session = raw as {
      title?: unknown;
      why?: unknown;
      model?: unknown;
      modelWhy?: unknown;
      after?: unknown;
      tasks?: unknown;
    };
    const model = MODELS.find((m) => m === session.model);
    const modelWhy = str(session.modelWhy, 120);
    const steps = (Array.isArray(session.tasks) ? session.tasks : [])
      .map((t) => ({ title: str(t?.title, 120), goal: str(t?.goal, 20_000) }))
      .filter((t): t is { title: string; goal: string } => Boolean(t.title && t.goal));
    if (steps.length === 0 || out.length + steps.length > 16) return;
    const after = (Array.isArray(session.after) ? session.after : [])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= s && lastStep[n - 1] !== undefined)
      .map((n) => lastStep[n - 1] as number);
    const index = lastStep.filter((n) => n !== undefined).length;
    for (const step of steps) {
      out.push({
        ...step,
        session: index,
        sessionTitle: str(session.title, 80) ?? `Session ${index + 1}`,
        ...(str(session.why, 200) ? { why: str(session.why, 200) } : {}),
        ...(model ? { model } : {}),
        ...(model && modelWhy ? { modelWhy } : {}),
        ...(after.length > 0 ? { after: [...new Set(after)] } : {}),
      });
    }
    lastStep[s] = out.length - 1;
  });
  return out;
}
