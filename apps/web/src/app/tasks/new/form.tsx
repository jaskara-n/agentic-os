"use client";

import { useState } from "react";
import { Button, Field, inputClass, Panel } from "@/components/ui";
import { createTask } from "@/lib/actions";
import type { ProjectRef } from "@/lib/data";

const AGENTS = [
  { value: "claude", label: "Claude", hint: "Strong at large changes and reasoning" },
  { value: "codex", label: "Codex", hint: "Fast, good at focused fixes" },
];

export function NewTaskForm({
  projects,
  initialProject,
}: {
  projects: ProjectRef[];
  initialProject?: string;
}) {
  const [loop, setLoop] = useState(false);
  const [agent, setAgent] = useState("claude");

  return (
    <form action={createTask} className="space-y-6">
      <Panel className="space-y-5 p-6">
        <Field label="Project">
          <select name="project" className={inputClass} defaultValue={initialProject} required>
            {projects.map((p) => (
              <option key={`${p.domain}/${p.project}`} value={`${p.domain}/${p.project}`}>
                {p.project} ({p.domain})
              </option>
            ))}
          </select>
        </Field>
        <Field label="What should be done?">
          <textarea
            name="goal"
            rows={5}
            required
            className={inputClass}
            placeholder="Fix the redirect loop after the session expires. Users should land back on the page they were on."
          />
        </Field>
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
                  onChange={() => setAgent(a.value)}
                  className="sr-only"
                />
                <span className="block font-semibold">{a.label}</span>
                <span className="block text-[13px] text-muted">{a.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">How should it run?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { value: false, label: "Once", hint: "One go, then you review" },
              {
                value: true,
                label: "Until it passes",
                hint: "Retries with fresh context until the check passes",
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
          label="How do we know it's done?"
          hint={
            loop
              ? "Required for loops. A command that exits 0 when the work is done. The agent can't edit it."
              : "Optional. A command that exits 0 when the work is done, e.g. npm test."
          }
        >
          <input
            name="checkCmd"
            required={loop}
            className={`${inputClass} font-mono text-sm`}
            placeholder="npm test"
          />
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
      </Panel>

      <Panel className="space-y-5 p-6">
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" name="planGate" className="mt-1 size-4 accent-[var(--signal)]" />
          <span>
            <span className="block font-semibold">Show me a plan first</span>
            <span className="block text-[13px] text-muted">
              The agent writes a short plan (goal, steps, files, risks, check) and changes nothing
              until you approve.
            </span>
          </span>
        </label>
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
