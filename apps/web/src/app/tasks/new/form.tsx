"use client";

import { useState } from "react";
import { PasteImages } from "@/components/paste-images";
import { Button, Field, inputClass, Panel } from "@/components/ui";
import { createTask } from "@/lib/actions";
import type { ProjectRef } from "@/lib/data";

const BROWSER_LABEL = {
  none: "No browser",
  headless: "Headless browser (private, no logins)",
  chrome: "Your Chrome (signed in, Claude only)",
};

type Kind = "build" | "chat" | "interview" | "design";

const KINDS: { value: Kind; label: string; hint: string }[] = [
  { value: "build", label: "Build", hint: "Change the code, prove it's done" },
  {
    value: "chat",
    label: "Chat",
    hint: "Brainstorm in rounds → notes, a spec, a design or a task list. No code changes",
  },
  {
    value: "interview",
    label: "Product interview",
    hint: "It questions you in rounds → product spec. No code changes",
  },
  {
    value: "design",
    label: "Design interview",
    hint: "It questions you in rounds → diagrams and decisions. No code changes",
  },
];

const GOAL: Record<Kind, { label: string; placeholder: string }> = {
  build: {
    label: "What should be done?",
    placeholder:
      "Fix the redirect loop after the session expires. Users should land back on the page they were on.",
  },
  chat: {
    label: "What do you want to talk through?",
    placeholder: "How should pricing work? Free tier or trial? I lean towards a free tier.",
  },
  interview: {
    label: "What is the product? Add anything you already know",
    placeholder:
      "A booking app for small gyms. Owners manage classes on their phone. Hackathon, must use Supabase.",
  },
  design: {
    label: "What should the design cover?",
    placeholder:
      "How bookings, payments and notifications fit together. I want one API and Postgres.",
  },
};

const AGENTS = [
  { value: "claude", label: "Claude", hint: "Strong at large changes and reasoning" },
  { value: "codex", label: "Codex", hint: "Fast, good at focused fixes" },
];

export function NewTaskForm({
  projects,
  accounts,
  initialProject,
  initialKind = "build",
}: {
  projects: ProjectRef[];
  accounts: Record<"claude" | "codex", string[]>;
  initialProject?: string;
  initialKind?: Kind;
}) {
  const [loop, setLoop] = useState(false);
  const [kind, setKind] = useState<Kind>(initialKind);
  const interview = kind !== "build";
  const [projectKey, setProjectKey] = useState(
    initialProject ?? `${projects[0]?.domain}/${projects[0]?.project}`,
  );
  const selected = projects.find((p) => `${p.domain}/${p.project}` === projectKey);
  // Starts on the project's default agent; picking a project resets it to that project's.
  const [agent, setAgent] = useState<"claude" | "codex">(selected?.agent ?? "claude");
  const fallback = selected?.defaultAccounts[agent];
  const from = { task: "", project: "project setting", area: "area setting", default: "default" };

  return (
    <form action={createTask} className="space-y-6">
      <Panel className="space-y-5 p-6">
        <Field label="Project">
          <select
            name="project"
            className={inputClass}
            value={projectKey}
            onChange={(e) => {
              setProjectKey(e.target.value);
              const next = projects.find((p) => `${p.domain}/${p.project}` === e.target.value);
              if (next) setAgent(next.agent);
            }}
            required
          >
            {projects.map((p) => (
              <option key={`${p.domain}/${p.project}`} value={`${p.domain}/${p.project}`}>
                {p.project} ({p.domain})
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">What kind of task?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {KINDS.map((k) => (
              <label
                key={k.value}
                className={`cursor-pointer rounded-lg border p-3 transition ${kind === k.value ? "border-ink ring-1 ring-ink" : "border-line hover:border-muted"}`}
              >
                <input
                  type="radio"
                  name="kind"
                  value={k.value}
                  checked={kind === k.value}
                  onChange={() => setKind(k.value)}
                  className="sr-only"
                />
                <span className="block font-semibold">{k.label}</span>
                <span className="block text-[13px] text-muted">{k.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field
          label={GOAL[kind].label}
          hint={
            !interview && selected && selected.always.length > 0
              ? `Every task here also proves: ${selected.always.join("; ")}`
              : undefined
          }
        >
          <textarea
            key={kind}
            name="goal"
            rows={interview ? 3 : 5}
            required
            className={inputClass}
            placeholder={GOAL[kind].placeholder}
          />
        </Field>
        <PasteImages />
      </Panel>

      <Panel className="space-y-5 p-6">
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Agent</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {AGENTS.map((a) => (
              <label
                key={a.value}
                className={`cursor-pointer rounded-lg border p-3 transition ${agent === a.value ? "border-ink ring-1 ring-ink" : "border-line hover:border-muted"}`}
              >
                <input
                  type="radio"
                  name="agent"
                  value={a.value}
                  checked={agent === a.value}
                  onChange={() => setAgent(a.value as "claude" | "codex")}
                  className="sr-only"
                />
                <span className="block font-semibold">{a.label}</span>
                <span className="block text-[13px] text-muted">{a.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <Field
          label="Account"
          hint="Which login runs it. Set defaults per area (area.yaml) or project (project.yaml)."
        >
          <select key={agent} name="account" className={inputClass} defaultValue="">
            <option value="">
              {fallback ? `${fallback.name} (${from[fallback.from]})` : "Default"}
            </option>
            {accounts[agent]
              .filter((a) => a !== fallback?.name)
              .map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
          </select>
        </Field>

        {!interview && (
          <>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">How should it run?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  { value: false, label: "Once", hint: "One go, then you review" },
                  {
                    value: true,
                    label: "Until it passes",
                    hint: "Retries with fresh context until the check passes and the proof is written",
                  },
                ].map((m) => (
                  <label
                    key={m.label}
                    className={`cursor-pointer rounded-lg border p-3 transition ${loop === m.value ? "border-ink ring-1 ring-ink" : "border-line hover:border-muted"}`}
                  >
                    <input
                      type="radio"
                      name="mode"
                      value={m.value ? "loop" : "single"}
                      checked={loop === m.value}
                      onChange={() => setLoop(m.value)}
                      className="sr-only"
                    />
                    <span className="block font-semibold">{m.label}</span>
                    <span className="block text-[13px] text-muted">{m.hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <Field
              label="Check command"
              hint="Optional. Runs after the agent finishes and must exit 0, e.g. npm test. The agent can't edit it. Either way, the agent writes proof for each “done when” item and you make the final call."
            >
              <input
                name="checkCmd"
                className={`${inputClass} font-mono text-sm`}
                placeholder="npm test"
              />
            </Field>

            <Field
              label="Check in a browser"
              hint="The agent starts the app on its own port and looks at it. Set defaults with browser: in area.yaml or project.yaml."
            >
              <select key={projectKey} name="browser" className={inputClass} defaultValue="">
                <option value="">
                  {BROWSER_LABEL[selected?.defaultBrowser.browser ?? "none"]} (
                  {from[selected?.defaultBrowser.from ?? "default"] || "default"})
                </option>
                {(["none", "headless", "chrome"] as const)
                  .filter((b) => b !== selected?.defaultBrowser.browser)
                  .filter((b) => b !== "chrome" || agent === "claude")
                  .map((b) => (
                    <option key={b} value={b}>
                      {BROWSER_LABEL[b]}
                    </option>
                  ))}
              </select>
            </Field>

            {loop && (
              <Field label="Most rounds to try">
                <input
                  name="maxIterations"
                  type="number"
                  min={1}
                  max={50}
                  defaultValue={5}
                  className={inputClass}
                />
              </Field>
            )}
          </>
        )}
      </Panel>

      <Panel className="space-y-5 p-6">
        {!interview && (
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" name="planGate" className="mt-1 size-4 accent-[var(--signal)]" />
            <span>
              <span className="block font-semibold">Show me a plan first</span>
              <span className="block text-[13px] text-muted">
                The agent writes a short plan with a “done when” checklist and changes nothing until
                you approve.
              </span>
            </span>
          </label>
        )}
        <Field
          label="Spending limit (USD)"
          hint="The task stops if it costs more than this. Leave empty for no limit."
        >
          <input
            name="budget"
            type="number"
            min={0}
            step="0.5"
            className={inputClass}
            placeholder="No limit"
          />
        </Field>
        <Field label="Title" hint="Optional. Uses the first line of the goal if left empty.">
          <input name="title" className={inputClass} />
        </Field>
      </Panel>

      <Button type="submit" className="w-full py-3 text-base">
        Create task
      </Button>
    </form>
  );
}
