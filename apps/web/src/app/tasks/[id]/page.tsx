import type { Progress, ToolCall } from "@aos/core";
import { doneWhen, isConversation, loadProject, screenshots } from "@aos/core";
import { FINISHED, type Model, type Task, type TaskEvent } from "@aos/core/client";
import {
  AlertTriangle,
  ChevronLeft,
  CircleCheck,
  CircleX,
  FileDiff,
  Globe,
  Info,
  Terminal,
  ThumbsDown,
  ThumbsUp,
  User,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AcceptButton } from "@/components/accept-button";
import { AutoRefresh } from "@/components/auto-refresh";
import { Conversation } from "@/components/conversation";
import { CommandLine } from "@/components/copy-button";
import { Inline, Markdown } from "@/components/markdown";
import { MessageAgent } from "@/components/message-agent";
import { ModelSelect } from "@/components/model-select";
import { planSection } from "@/components/tasks";
import {
  AgentMark,
  agentName,
  Button,
  Chip,
  inputClass,
  Meta,
  Panel,
  PanelHeader,
  RoundMeter,
  StatusBadge,
} from "@/components/ui";
import {
  allowProjectSite,
  approvePlan,
  rejectTask,
  setTaskModel,
  startWithoutWaiting,
  stopTask,
} from "@/lib/actions";
import { getTask } from "@/lib/data";
import { ago, duration, STATUS_LABEL, statusLook, usd } from "@/lib/format";

const CONVERSATION_NAME = {
  chat: "Chat",
  interview: "Product interview",
  design: "Design interview",
};

export default function TaskPage({ params }: PageProps<"/tasks/[id]">) {
  return (
    <Suspense fallback={<Meta>Loading task…</Meta>}>
      <TaskDetail params={params} />
    </Suspense>
  );
}

function repoOf(task: Task): string | null {
  try {
    return loadProject(task.domain, task.project).repo;
  } catch {
    return null;
  }
}

/** "Changed files: a, b" from the engine's final log line. */
function changedFiles(events: TaskEvent[]): string[] {
  const line = [...events]
    .reverse()
    .find((e) => e.type === "log" && e.message.includes("Changed files:"));
  const list = line?.message.split("Changed files:")[1]?.split("\n")[0]?.trim() ?? "";
  return list && list !== "none" && list !== "unknown" ? list.split(", ") : [];
}

async function TaskDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getTask(id);
  if (!data) notFound();
  const { task, events, messages, waitingOn, live, progress } = data;
  let projectModel: Model = "opus";
  try {
    projectModel = loadProject(task.domain, task.project).model;
  } catch {}
  // Claude's own logs: cost so far while it runs (an estimate), its exact total once runs end,
  // including runs cut off before they could report.
  const liveCost = live && live.costUsd > task.costUsd + 0.005 ? live.costUsd : null;
  const tokensIn = Math.max(task.tokensIn, live?.tokensIn ?? 0);
  const tokensOut = Math.max(task.tokensOut, live?.tokensOut ?? 0);
  const finished = FINISHED.includes(task.status);
  const awaiting = task.status === "awaiting_approval";
  const repo = repoOf(task);
  const files = changedFiles(events);
  const budgetUsed = task.budgetUsd ? Math.min(1, task.costUsd / task.budgetUsd) : null;
  const checklist = doneWhen(task.plan);
  const shots = screenshots(task.id);
  const reviewable = task.status === "done" && task.kind === "build";
  // Websites the agent was blocked from and asked for, not yet allowed for the project.
  const allowed = new Set(repo ? loadProject(task.domain, task.project).network : []);
  const needs = [
    ...new Set(
      events
        .filter((e) => e.type === "warning" && e.message.startsWith("Needs sites: "))
        .flatMap((e) => e.message.slice("Needs sites: ".length).split(", ")),
    ),
  ].filter((s) => !allowed.has(s));

  return (
    <div className="space-y-6">
      {!finished && <AutoRefresh />}
      <Link
        href="/tasks"
        className="inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-ink"
      >
        <ChevronLeft className="size-4" aria-hidden />
        Tasks
      </Link>

      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={task.status} review={task.review} kind={task.kind} />
          <span className="font-mono text-xs text-faint">{task.id}</span>
          <span className="text-xs text-faint">· created {ago(task.createdAt)}</span>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="max-w-3xl text-2xl font-semibold leading-tight tracking-tight">
            <Inline text={task.title} />
          </h1>
          <div className="flex gap-2">
            {awaiting && task.kind === "build" && (
              <>
                <form action={stopTask.bind(null, task.id)}>
                  <Button variant="danger">Reject</Button>
                </form>
                <form action={approvePlan.bind(null, task.id)}>
                  <Button variant="signal" disabled={checklist.length === 0}>
                    Approve and run
                  </Button>
                </form>
              </>
            )}
            {reviewable && !task.review && <AcceptButton id={task.id} />}
            {!finished && !awaiting && (
              <form action={stopTask.bind(null, task.id)}>
                <Button variant="secondary" className="text-fail" disabled={task.stopRequested}>
                  {task.stopRequested ? "Stopping…" : task.kind === "build" ? "Stop task" : "Stop"}
                </Button>
              </form>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip>
            {task.domain} / {task.project}
          </Chip>
          <Chip>
            <AgentMark agent={task.agent} />
            {agentName(task.agent)}
            {task.account ? ` · ${task.account}` : ""}
          </Chip>
          {task.kind === "build" ? (
            <Chip>
              {task.mode === "loop" ? `Until it passes, max ${task.maxIterations}` : "Once"}
            </Chip>
          ) : (
            <Chip>{CONVERSATION_NAME[task.kind]}</Chip>
          )}
          {task.branch && task.kind === "build" && (
            <Chip>
              <span className="font-mono">{task.branch}</span>
            </Chip>
          )}
        </div>
      </header>

      {needs.length > 0 && (
        <Panel className="border-signal/30">
          <div className="space-y-2 p-4">
            <p className="text-[13px] font-semibold">The agent needed websites it couldn't reach</p>
            <p className="text-[13px] text-muted">
              Agents only reach websites you allow for {task.project}. Allow these if you trust
              them, then run the task again.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {needs.map((site) => (
                <form
                  key={site}
                  action={allowProjectSite.bind(null, task.domain, task.project, site)}
                >
                  <Button variant="secondary" size="sm">
                    Allow {site}
                  </Button>
                </form>
              ))}
            </div>
          </div>
        </Panel>
      )}

      {waitingOn.length > 0 && (
        <Panel className="border-signal/30">
          <div className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div className="min-w-0 space-y-1">
              <p className="text-[13px] font-semibold">Waiting for earlier work</p>
              <p className="text-[13px] text-muted">
                This builds on the tasks below. It starts on its own once you accept them.
              </p>
              <ul className="space-y-0.5 pt-1 text-[13px]">
                {waitingOn.map((t) => (
                  <li key={t.id}>
                    <Link href={`/tasks/${t.id}`} className="font-medium hover:underline">
                      <Inline text={t.title} />
                    </Link>{" "}
                    <span className="text-muted">
                      · {statusLook(t.status, t.review, t.kind).label.toLowerCase()}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <form action={startWithoutWaiting.bind(null, task.id)}>
              <Button variant="secondary" size="sm">
                Start without waiting
              </Button>
            </form>
          </div>
        </Panel>
      )}

      {task.error && (
        <div className="flex gap-3 rounded-xl border border-fail/30 bg-fail/[0.06] p-4">
          <CircleX className="mt-0.5 size-4 shrink-0 text-fail" aria-hidden />
          <div>
            <p className="text-[13px] font-semibold text-fail">Why it stopped</p>
            <p className="mt-0.5 text-[13px]">{task.error}</p>
          </div>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          <Conversation task={task} messages={messages} />

          {task.kind === "build" && task.plan && (
            <Panel className={awaiting ? "border-signal/40" : ""}>
              <PanelHeader
                title="Plan"
                action={
                  awaiting ? (
                    <span className="text-xs text-signal">Waiting for your approval</span>
                  ) : undefined
                }
              />
              <div className="space-y-4 p-4">
                {awaiting && checklist.length === 0 && (
                  <p className="flex items-center gap-2 rounded-lg border border-signal/30 bg-signal/[0.06] px-3 py-2 text-[13px]">
                    <AlertTriangle className="size-4 shrink-0 text-signal" aria-hidden />
                    This plan has no "Done when" checklist, so there's nothing to judge the result
                    by. Reject it and run the task again.
                  </p>
                )}
                {["Goal", "Steps", "Files", "Risks", "Done when", "How we'll check"].map((name) => {
                  const body = planSection(task.plan, name);
                  return body ? (
                    <div key={name}>
                      <h3 className="mb-1 text-xs font-semibold text-muted">{name}</h3>
                      <Markdown>{body}</Markdown>
                    </div>
                  ) : null;
                })}
              </div>
            </Panel>
          )}

          {(task.proof || shots.length > 0) && (
            <Panel>
              <PanelHeader title="Proof" icon={<CircleCheck className="size-4" />} />
              <div className="space-y-4 p-4">
                {task.proof ? (
                  <Markdown>{task.proof}</Markdown>
                ) : (
                  <p className="text-[13px] text-muted">The agent wrote no proof file.</p>
                )}
                {shots.length > 0 && (
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {shots.map((name) => (
                      <li key={name}>
                        <a
                          href={`/api/proof/${task.id}/${name}`}
                          target="_blank"
                          rel="noreferrer"
                          className="block overflow-hidden rounded-lg border border-line transition hover:border-line-strong"
                        >
                          {/* biome-ignore lint/performance/noImgElement: local screenshots, no optimisation needed */}
                          <img
                            src={`/api/proof/${task.id}/${name}`}
                            alt={`Screenshot ${name}`}
                            loading="lazy"
                            className="aspect-video w-full bg-canvas object-cover object-top"
                          />
                          <span className="block truncate border-t border-line px-2.5 py-1.5 font-mono text-[11px] text-muted">
                            {name}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Panel>
          )}

          {progress && <Steps progress={progress} />}

          <Panel>
            <PanelHeader title="Goal" />
            <p className="max-w-[72ch] whitespace-pre-wrap p-4 text-[13px] leading-relaxed">
              {task.goal}
            </p>
          </Panel>

          <Panel>
            <PanelHeader
              title="Activity"
              count={events.length}
              action={
                !finished ? (
                  <span className="flex items-center gap-1.5 text-xs text-live">
                    <span className="live-dot size-1.5 rounded-full bg-live" />
                    Live
                  </span>
                ) : undefined
              }
            />
            <Timeline events={events} calls={live?.calls ?? []} />
            {task.agent === "claude" &&
              !isConversation(task.kind) &&
              task.status !== "cancelled" &&
              task.status !== "awaiting_approval" && (
                <div className="border-t border-line">
                  <MessageAgent
                    id={task.id}
                    model={task.model ?? projectModel}
                    waiting={task.nudge}
                    stage={!finished ? "running" : task.review === "accepted" ? "merged" : "review"}
                  />
                </div>
              )}
          </Panel>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6">
          {reviewable && (
            <Verdict
              task={task}
              warnings={[
                ...new Set(events.filter((e) => e.type === "warning").map((e) => e.message)),
              ]}
            />
          )}
          <Panel>
            <PanelHeader title="Details" />
            <dl className="divide-y divide-line text-[13px]">
              <Fact label="Rounds">
                <span className="tabular-nums">
                  {task.iterations} / {task.maxIterations}
                </span>
                <RoundMeter task={task} className="mt-1.5 w-full" />
              </Fact>
              <Fact label="Cost">
                <span className="tabular-nums">
                  {liveCost !== null ? (
                    live?.exact ? (
                      <span title="Claude's own total for every run of this task">
                        {usd(liveCost)}
                      </span>
                    ) : (
                      <span title="Estimated at API prices from the agent's logs; exact once the run ends">
                        ≈ {usd(liveCost)}
                        {finished ? "" : " so far"}
                      </span>
                    )
                  ) : (
                    usd(task.costUsd)
                  )}
                  {task.budgetUsd ? (
                    <span className="text-faint"> of {usd(task.budgetUsd)}</span>
                  ) : null}
                </span>
                {budgetUsed !== null && (
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line-strong/60">
                    <span
                      className={`block h-full rounded-full ${budgetUsed > 0.85 ? "bg-signal" : "bg-brand"}`}
                      style={{ width: `${Math.max(3, budgetUsed * 100)}%` }}
                    />
                  </span>
                )}
              </Fact>
              {task.agent === "claude" && task.status === "queued" && (
                <Fact label="Model">
                  <ModelSelect
                    action={setTaskModel.bind(null, task.id)}
                    value={task.model ?? ""}
                    label="Model for this task"
                    allowDefault
                  />
                </Fact>
              )}
              {live?.model && (
                <Fact label="Model">
                  <span className="font-mono text-xs">{live.model}</span>
                  {live.effort && <span className="text-muted"> · {live.effort} effort</span>}
                  {live.helperModels.length > 0 && (
                    <span className="block text-xs text-muted">
                      Helpers: {live.helperModels.join(", ")}
                    </span>
                  )}
                </Fact>
              )}
              <Fact label="Tokens">
                <span className="tabular-nums">
                  {fmtK(tokensIn)} in · {fmtK(tokensOut)} out
                </span>
              </Fact>
              <Fact label="Time">
                <span className="tabular-nums">
                  {duration(task.createdAt, finished ? task.updatedAt : Date.now())}
                </span>
              </Fact>
              <Fact label="Check">
                {task.checkCmd ? (
                  <code className="font-mono text-xs">{task.checkCmd}</code>
                ) : (
                  <span className="text-muted">Proof and your review</span>
                )}
              </Fact>
              {task.browser && task.browser !== "none" && (
                <Fact label="Browser">
                  <span className="inline-flex items-center gap-1.5">
                    <Globe className="size-3.5 text-faint" aria-hidden />
                    {task.browser === "chrome" ? "Your Chrome" : "Headless"}
                  </span>
                </Fact>
              )}
            </dl>
          </Panel>

          {task.branch && (finished || files.length > 0) && (
            <Panel>
              <PanelHeader title="Review the work" icon={<FileDiff className="size-4" />} />
              <div className="space-y-3 p-4">
                {files.length > 0 && (
                  <ul className="space-y-1">
                    {files.map((f) => (
                      <li key={f} className="truncate font-mono text-xs">
                        {f}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-muted">
                  Your main branch is untouched. See the changes, then merge if you like them:
                </p>
                {repo && <CommandLine cmd={`cd ${repo}`} />}
                <CommandLine cmd={`git diff main...${task.branch}`} />
                <CommandLine cmd={`git merge ${task.branch}`} />
              </div>
            </Panel>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Your call on finished work: keep it or turn it down (with a reason future tasks can learn from). */
function Verdict({ task, warnings }: { task: Task; warnings: string[] }) {
  if (task.review) {
    const accepted = task.review === "accepted";
    return (
      <Panel className={accepted ? "border-ok/30" : "border-fail/30"}>
        <div className="flex items-start gap-3 p-4">
          {accepted ? (
            <ThumbsUp className="mt-0.5 size-4 text-ok" aria-hidden />
          ) : (
            <ThumbsDown className="mt-0.5 size-4 text-fail" aria-hidden />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold">
              {accepted ? "You accepted this" : "You rejected this"}
            </p>
            {task.reviewNote && <p className="mt-0.5 text-[13px] text-muted">{task.reviewNote}</p>}
            {accepted ? (
              <form action={rejectTask.bind(null, task.id)} className="mt-2">
                <Button variant="quiet" size="sm">
                  Change to rejected
                </Button>
              </form>
            ) : (
              <div className="mt-2">
                <AcceptButton id={task.id} variant="quiet" size="sm" label="Change to accepted" />
              </div>
            )}
          </div>
        </div>
      </Panel>
    );
  }
  return (
    <Panel className="border-ok/30">
      <PanelHeader title="Your verdict" />
      <div className="space-y-3 p-4">
        <p className="text-[13px] text-muted">
          The agent says it's done{task.checkCmd ? " and the check passed" : ""}. Read the proof and
          the changes, then decide. This is what the success rate counts.
        </p>
        {warnings.length > 0 && (
          <div className="space-y-1 rounded-lg border border-signal/30 bg-signal/[0.06] px-3 py-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-signal">
              <AlertTriangle className="size-3.5" aria-hidden />
              Look closely
            </p>
            <ul className="space-y-1 text-[13px]">
              {warnings.slice(0, 5).map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        <AcceptButton id={task.id} wide />
        <p className="text-xs text-muted">
          Accepting merges this task's branch into your code, so tasks after it build on it.
        </p>
        <form action={rejectTask.bind(null, task.id)} className="space-y-2">
          <input
            name="note"
            placeholder="Why not? Becomes a lesson you can save"
            aria-label="Reason for rejecting"
            className={`${inputClass} text-[13px]`}
          />
          <Button variant="secondary" className="w-full text-fail">
            <ThumbsDown className="size-4" aria-hidden />
            Reject
          </Button>
        </form>
      </div>
    </Panel>
  );
}

function fmtK(n: number) {
  return n < 1000 ? String(n) : `${(n / 1000).toFixed(1)}k`;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] items-start gap-2 px-4 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

type Item =
  | { kind: "event"; event: TaskEvent }
  | { kind: "tools"; id: number; ts: string; names: string[] };

/**
 * Consecutive tool calls, the lead's and its helpers', fold into one row ("Bash ×3, Edit ×2");
 * cost lines are left out.
 */
function group(events: TaskEvent[]): Item[] {
  const items: Item[] = [];
  for (const e of events) {
    if (e.type === "cost") continue;
    const call = e.type === "agent" ? /^(?:\[[^\]]+\] )?tool: (.+)$/.exec(e.message) : null;
    const tool = call?.[1] ?? null;
    const last = items.at(-1);
    if (tool && last?.kind === "tools") last.names.push(tool);
    else if (tool) items.push({ kind: "tools", id: e.id, ts: e.ts, names: [tool] });
    else items.push({ kind: "event", event: e });
  }
  return items;
}

function toolSummary(names: string[]) {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n)).join(", ");
}

/** The tool calls behind one "Used …" row: from its time until the next row's. */
function callsFor(calls: ToolCall[], from: string, until: string | undefined): ToolCall[] {
  const start = new Date(from).getTime() - 3000;
  const end = until ? new Date(until).getTime() : Number.POSITIVE_INFINITY;
  return calls.filter((c) => {
    const t = new Date(c.ts).getTime();
    return t >= start && t < end;
  });
}

function Timeline({ events, calls }: { events: TaskEvent[]; calls: ToolCall[] }) {
  // Newest first, so the latest work is what you see.
  const items = group(events).reverse();
  return (
    <ol className="relative max-h-[44rem] space-y-0.5 overflow-y-auto p-3">
      {items.map((item, i) => {
        const next = items[i - 1];
        const nextTs = next ? (next.kind === "tools" ? next.ts : next.event.ts) : undefined;
        const ts = item.kind === "tools" ? item.ts : item.event.ts;
        const key = item.kind === "tools" ? `t${item.id}` : item.event.id;
        return (
          <li
            key={key}
            className="grid grid-cols-[3.5rem_1.25rem_1fr] gap-2 rounded-lg px-1 py-1.5"
          >
            <time className="pt-0.5 font-mono text-[11px] tabular-nums text-faint">
              {ts.slice(11, 19)}
            </time>
            {item.kind === "tools" ? (
              <>
                <Wrench className="mt-0.5 size-3.5 text-faint" aria-hidden />
                <ToolRow names={item.names} calls={callsFor(calls, item.ts, nextTs)} />
              </>
            ) : (
              <EventRow event={item.event} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function EventRow({ event: e }: { event: TaskEvent }) {
  if (e.type === "you") {
    return (
      <>
        <User className="mt-0.5 size-3.5 text-ink" aria-hidden />
        <div className="min-w-0 rounded-lg bg-brand/10 px-3 py-2 ring-1 ring-brand/30">
          <span className="text-xs font-semibold text-muted">You</span>
          <p className="whitespace-pre-wrap text-[13px]">{e.message}</p>
        </div>
      </>
    );
  }
  if (e.type === "status") {
    const label = STATUS_LABEL[e.message as keyof typeof STATUS_LABEL] ?? e.message;
    return (
      <>
        <span
          className="mt-1.5 size-2 justify-self-center rounded-full bg-line-strong"
          aria-hidden
        />
        <span className="text-xs font-semibold text-muted">{label}</span>
      </>
    );
  }
  if (e.type === "agent") {
    return (
      <>
        <Terminal className="mt-0.5 size-3.5 text-brand" aria-hidden />
        <div className="min-w-0 rounded-lg border border-line bg-canvas/50 px-3 py-2">
          <Markdown>{e.message}</Markdown>
        </div>
      </>
    );
  }
  if (e.type === "check") {
    const passed = e.message.startsWith("passed");
    return (
      <>
        {passed ? (
          <CircleCheck className="mt-0.5 size-3.5 text-ok" aria-hidden />
        ) : (
          <CircleX className="mt-0.5 size-3.5 text-fail" aria-hidden />
        )}
        <div className="min-w-0">
          <span className={`text-xs font-semibold ${passed ? "text-ok" : "text-fail"}`}>
            {passed ? "Check passed" : "Check failed"}
          </span>
          {!passed && (
            <details className="mt-1">
              <summary className="cursor-pointer text-xs text-muted">Output</summary>
              <pre className="mt-1 max-h-64 overflow-auto rounded-lg border border-line bg-canvas p-2 font-mono text-[11px]">
                {e.message.replace(/^failed:\n?/, "")}
              </pre>
            </details>
          )}
        </div>
      </>
    );
  }
  const Icon = e.type === "warning" || e.type === "error" ? AlertTriangle : Info;
  const tone =
    e.type === "warning" ? "text-signal" : e.type === "error" ? "text-fail" : "text-muted";
  return (
    <>
      <Icon
        className={`mt-0.5 size-3.5 ${tone === "text-muted" ? "text-faint" : tone}`}
        aria-hidden
      />
      <span className={`whitespace-pre-wrap break-words text-xs ${tone}`}>{e.message}</span>
    </>
  );
}

/** "Used Bash ×3": click to see each command and file, and which helper ran it. */
function ToolRow({ names, calls }: { names: string[]; calls: ToolCall[] }) {
  if (calls.length === 0) {
    return <span className="text-xs text-muted">Used {toolSummary(names)}</span>;
  }
  return (
    <details className="min-w-0">
      <summary className="cursor-pointer text-xs text-muted hover:text-ink">
        Used {toolSummary(calls.map((c) => c.name))}
      </summary>
      <ul className="mt-1.5 space-y-1 border-l border-line pl-3">
        {calls.map((c) => (
          <li key={`${c.ts}-${c.name}-${c.detail}`} className="text-xs">
            <span className="font-medium text-muted">{c.name}</span>
            {c.helper && <span className="ml-1.5 text-faint">· helper: {c.helper}</span>}
            {c.detail && (
              <code className="mt-0.5 block break-all font-mono text-[11px] text-ink/80">
                {c.detail}
              </code>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** A multi-step task's checklist: done, in progress, still to do, with its commits so far. */
function Steps({ progress }: { progress: Progress }) {
  const done = progress.steps.filter((s) => s.state === "done").length;
  return (
    <Panel>
      <PanelHeader title="Steps" count={`${done} of ${progress.steps.length} done`} />
      <ol className="space-y-1.5 p-4">
        {progress.steps.map((s) => (
          <li key={s.n} className="flex items-start gap-2.5 text-[13px]">
            {s.state === "done" ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Done" />
            ) : s.state === "doing" ? (
              <span
                className="live-dot mt-1.5 size-2.5 shrink-0 rounded-full bg-live"
                role="img"
                aria-label="In progress"
              />
            ) : (
              <span
                className="mt-1 size-3.5 shrink-0 rounded-full ring-1 ring-line-strong"
                role="img"
                aria-label="To do"
              />
            )}
            <span className={s.state === "todo" ? "text-muted" : ""}>
              {s.n}. <Inline text={s.title} />
              {s.state === "doing" && <span className="ml-2 text-xs text-live">working on it</span>}
            </span>
          </li>
        ))}
      </ol>
      {progress.commits.length > 0 && (
        <details className="border-t border-line px-4 py-2.5">
          <summary className="cursor-pointer text-xs text-muted">
            {progress.commits.length} {progress.commits.length === 1 ? "commit" : "commits"} so far
          </summary>
          <ul className="mt-1.5 space-y-0.5 text-xs text-muted">
            {progress.commits.map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: commit subjects can repeat
              <li key={i}>{c}</li>
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}
