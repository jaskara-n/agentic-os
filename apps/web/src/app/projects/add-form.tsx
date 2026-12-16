"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass, Panel } from "@/components/ui";
import { createProject } from "@/lib/actions";

export function AddProjectForm({ domains }: { domains: string[] }) {
  const [error, action, pending] = useActionState(createProject, null);
  const [name, setName] = useState("");

  return (
    <Panel className="p-6">
      <form action={action} className="grid gap-4 md:grid-cols-2">
        <Field label="Name" hint="Letters, numbers, - and _ only.">
          <input
            name="name"
            className={inputClass}
            required
            pattern="[\w.\-]+"
            placeholder="gym-booking"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Area">
          <select name="domain" className={inputClass} defaultValue="personal" required>
            {domains.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Code folder"
          hint="Created if missing. A new or empty folder gets git and a first empty commit (local only, nothing is pushed)."
        >
          <input
            name="repo"
            className={inputClass}
            placeholder={`~/projects/${name || "gym-booking"}`}
          />
        </Field>
        <Field label="Default agent" hint="You can still pick per task.">
          <select name="agent" className={inputClass} defaultValue="claude">
            <option value="claude">Claude</option>
            <option value="codex">Codex</option>
          </select>
        </Field>
        <Field label="Done check (optional)" hint="A command every task must pass, e.g. npm test.">
          <input name="check" className={inputClass} placeholder="npm test" />
        </Field>
        <div className="flex items-end gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add project"}
          </Button>
          {error && (
            <p role="alert" className="text-sm text-fail">
              {error}
            </p>
          )}
        </div>
      </form>
    </Panel>
  );
}
