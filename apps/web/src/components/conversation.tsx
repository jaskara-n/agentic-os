import { defaultWrap, isConversation } from "@aos/core";
import { type Message, MODELS, type Model, type SuggestedTask, type Task } from "@aos/core/client";
import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { Composer } from "@/components/composer";
import { Markdown } from "@/components/markdown";
import { AgentMark, agentName, Button, Panel, PanelHeader } from "@/components/ui";
import { queueSuggestedTasks } from "@/lib/actions";
import { ago } from "@/lib/format";

const PURPOSE = {
  chat: "Think it through together. Write notes, a spec, a design or a task list whenever you're ready.",
  interview: "It questions you until the product spec can be written. Press Write spec when ready.",
  design: "It questions you until the system design can be written. Press Write design when ready.",
};

/** A conversation task's thread: the rounds so far, then your turn or the agent thinking. */
export function Conversation({ task, messages }: { task: Task; messages: Message[] }) {
  if (!isConversation(task.kind)) return null;
  const yourTurn = task.status === "awaiting_approval";
  const thinking = task.status === "queued" || task.status === "planning";

  return (
    <Panel className={yourTurn ? "border-signal/40" : ""}>
      <PanelHeader
        title="Conversation"
        count={messages.length}
        action={
          yourTurn ? (
            <span className="text-xs text-signal">Your turn</span>
          ) : thinking ? (
            <span className="text-xs text-live">{agentName(task.agent)} is thinking…</span>
          ) : undefined
        }
      />
      <div className="space-y-5 p-4">
        <p className="text-[13px] text-muted">{PURPOSE[task.kind]}</p>
        <ol className="space-y-4">
          {messages.map((m) => (
            <li key={m.id} className={m.role === "you" ? "flex justify-end" : "flex gap-3"}>
              {m.role === "you" ? (
                <div className="max-w-[85%] rounded-xl rounded-br-sm bg-raised px-3.5 py-2.5">
                  <p className="whitespace-pre-wrap text-[13px]">{m.text}</p>
                  <p className="mt-1 text-right text-[11px] text-faint">{ago(m.ts)}</p>
                </div>
              ) : (
                <>
                  <AgentMark agent={task.agent} size="md" />
                  <div className="min-w-0 flex-1 space-y-3">
                    <Markdown>{m.text}</Markdown>
                    {m.tasks && <TaskPicker task={task} message={m} />}
                    <p className="text-[11px] text-faint">{ago(m.ts)}</p>
                  </div>
                </>
              )}
            </li>
          ))}
          {thinking && (
            <li className="flex items-center gap-3">
              <AgentMark agent={task.agent} size="md" />
              <span className="text-[13px] text-muted">
                {task.wrap ? `Writing the ${task.wrap}…` : "Thinking…"} Activity below shows what
                it's reading.
              </span>
            </li>
          )}
        </ol>
        {yourTurn && <Composer id={task.id} primary={defaultWrap(task.kind)} />}
        {task.status === "done" && (
          <p className="text-[13px] text-muted">This conversation has ended.</p>
        )}
      </div>
    </Panel>
  );
}

/** One suggested step: tick it to queue it, open it to read the goal. */
function Step({ t, i }: { t: SuggestedTask; i: number }) {
  return (
    <li className="flex gap-2.5">
      {t.queued ? (
        <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Queued" />
      ) : (
        <input
          type="checkbox"
          name="pick"
          value={i}
          defaultChecked
          aria-label={t.title}
          className="mt-1 size-3.5 shrink-0 accent-[var(--color-brand)]"
        />
      )}
      <div className="min-w-0 flex-1">
        {t.queued && (
          <Link
            href={`/tasks/${t.queued}`}
            className="float-right ml-3 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-line hover:bg-raised"
          >
            Open task →
          </Link>
        )}
        <details>
          <summary className="cursor-pointer text-[13px] font-medium">
            {i + 1}. {t.title}
            {t.session === undefined && t.after && t.after.length > 0 && (
              <span className="ml-2 text-xs font-normal text-muted">
                after {t.after.map((n) => n + 1).join(", ")}
              </span>
            )}
          </summary>
          <div className="mt-2 border-l border-line pl-3">
            <Markdown>{t.goal}</Markdown>
          </div>
        </details>
      </div>
    </li>
  );
}

/**
 * The build work a "Plan tasks" reply suggests, grouped into agent sessions when the planner
 * grouped it. Tick what to queue, then pick how many agents do it.
 */
const HOW_LABEL = {
  sessions: "Queue sessions",
  separate: "One agent per step",
  together: "One agent does all",
} as const;

const MODEL_LABEL = {
  opus: "Opus (hardest work)",
  sonnet: "Sonnet (most work)",
  haiku: "Haiku (tiny changes)",
};

/** The model for one session's agent: the planner's pick, which you can change. */
function ModelPick({
  steps,
  suggested,
  why,
}: {
  steps: number[];
  suggested?: Model;
  why?: string;
}) {
  return (
    <label className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
      Model
      <select
        name="model"
        defaultValue={`${steps.join(",")}:${suggested ?? ""}`}
        className="rounded-md border border-line bg-canvas px-1.5 py-0.5 text-xs text-ink"
      >
        <option value={`${steps.join(",")}:`}>Project default</option>
        {MODELS.map((m) => (
          <option key={m} value={`${steps.join(",")}:${m}`}>
            {MODEL_LABEL[m]}
          </option>
        ))}
      </select>
      {suggested && why && <span>suggested: {why}</span>}
    </label>
  );
}

function TaskPicker({ task, message }: { task: Task; message: Message }) {
  const tasks = message.tasks ?? [];
  const open = tasks.filter((t) => !t.queued).length;
  const hasSessions = tasks.some((t) => t.session !== undefined);
  const sessions = new Map<number, number[]>();
  tasks.forEach((t, i) => {
    sessions.set(t.session ?? -1 - i, [...(sessions.get(t.session ?? -1 - i) ?? []), i]);
  });
  // A session's place in the list, for "after session 1".
  const sessionNumber = (step: number) =>
    [...sessions.keys()].indexOf(tasks[step]?.session ?? -1 - step) + 1;
  // The ways to run this list, the planner's suggestion first.
  const hows = (["sessions", "separate", "together"] as const).filter(
    (h) => (h !== "sessions" || hasSessions) && (h !== "together" || open > 1),
  );
  const suggested = tasks[0]?.how && hows.includes(tasks[0].how) ? tasks[0].how : undefined;
  const best = suggested ?? hows[0];

  return (
    <form
      action={queueSuggestedTasks.bind(null, task.id, message.id)}
      className="space-y-3 rounded-lg border border-line p-3"
    >
      {hasSessions ? (
        <ol className="space-y-3">
          {[...sessions.entries()].map(([key, steps], n) => {
            const first = tasks[steps[0] ?? 0];
            const after = [...new Set((first?.after ?? []).map(sessionNumber))];
            return (
              <li key={key} className="space-y-2 rounded-md bg-raised/40 p-2.5">
                <div>
                  <p className="text-[13px] font-semibold">
                    Session {n + 1}: {first?.sessionTitle}
                    <span className="ml-2 text-xs font-normal text-muted">
                      {steps.length === 1 ? "1 step" : `${steps.length} steps, one agent`}
                      {after.length > 0 ? ` · after session ${after.join(", ")}` : ""}
                    </span>
                  </p>
                  {first?.why && <p className="text-xs text-muted">{first.why}</p>}
                  {steps.some((i) => !tasks[i]?.queued) && (
                    <ModelPick steps={steps} suggested={first?.model} why={first?.modelWhy} />
                  )}
                </div>
                <ul className="space-y-2">
                  {steps.map((i) => (
                    <Step key={`${message.id}-${i}`} t={tasks[i] as SuggestedTask} i={i} />
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      ) : (
        <ul className="space-y-2">
          {tasks.map((t, i) => (
            <Step key={`${message.id}-${t.title}`} t={t} i={i} />
          ))}
        </ul>
      )}
      {open > 0 && (
        <div className="space-y-2 border-t border-line pt-3">
          {suggested && (
            <p className="text-xs">
              <span className="font-semibold text-brand">Suggested: {HOW_LABEL[suggested]}</span>
              {tasks[0]?.howWhy && <span className="text-muted"> · {tasks[0].howWhy}</span>}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {hows.map((how) => (
              <Button
                key={how}
                type="submit"
                name="how"
                value={how}
                variant={how === best ? "primary" : "secondary"}
                size="sm"
              >
                {HOW_LABEL[how]}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted">
            Work runs in order: each agent starts once you accept the work it builds on.
            {hasSessions
              ? " Sessions are the planner's suggestion: one agent per session, one review each."
              : " You review each agent's work once."}
          </p>
        </div>
      )}
    </form>
  );
}
