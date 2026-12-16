"use client";

import { useState } from "react";
import { Button, Field, inputClass, Panel } from "@/components/ui";
import { addSkill } from "@/lib/actions";

export function AddSkillForm({ scopes }: { scopes: { value: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <Button variant="quiet" className="ring-1 ring-line" onClick={() => setOpen(true)}>
        New skill
      </Button>
    );
  }

  return (
    <Panel className="p-5">
      <form
        action={async (form) => {
          try {
            await addSkill(form);
            setError(null);
            setOpen(false);
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }}
        className="grid gap-4 sm:grid-cols-2"
      >
        <Field label="Name" hint="Lowercase and dashes, e.g. release-notes">
          <input
            name="name"
            required
            pattern="[a-z0-9][a-z0-9\-]*"
            maxLength={64}
            className={`${inputClass} font-mono text-sm`}
          />
        </Field>
        <Field label="Available to">
          <select name="scope" className={inputClass}>
            {scopes.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field
            label="When should agents use it?"
            hint="One line. Agents only see this until they need the skill, so make it specific."
          >
            <input
              name="description"
              required
              maxLength={1024}
              placeholder="Write release notes from the git log. Use when asked for a changelog."
              className={inputClass}
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Instructions" hint="The steps, in markdown. Loaded only when used.">
            <textarea
              name="instructions"
              required
              rows={8}
              placeholder={
                "1. Read git log since the last tag.\n2. Group into Added / Fixed / Changed.\n3. One plain line each."
              }
              className={`${inputClass} font-mono text-sm`}
            />
          </Field>
        </div>
        {error && <p className="text-[13px] text-fail sm:col-span-2">{error}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit">Create skill</Button>
          <Button type="button" variant="quiet" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}
