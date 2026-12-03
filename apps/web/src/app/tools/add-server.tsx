"use client";

import { useState } from "react";
import { Button, Field, inputClass, Panel } from "@/components/ui";
import { addMcpServer } from "@/lib/actions";

export function AddServerForm({ scopes }: { scopes: { value: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"stdio" | "http">("stdio");

  if (!open) {
    return (
      <Button variant="quiet" className="ring-1 ring-line" onClick={() => setOpen(true)}>
        Connect a tool
      </Button>
    );
  }

  return (
    <Panel className="p-5">
      <form
        action={async (form) => {
          await addMcpServer(form);
          setOpen(false);
        }}
        className="grid gap-4 sm:grid-cols-2"
      >
        <Field label="Name" hint="Unique across all scopes, e.g. github-work">
          <input name="name" required pattern="[\w-]+" className={inputClass} />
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
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-sm font-semibold">How it runs</legend>
          <div className="flex gap-2">
            {(["stdio", "http"] as const).map((k) => (
              <label
                key={k}
                className={`cursor-pointer rounded-lg border px-3 py-2 text-sm ${kind === k ? "border-ink ring-1 ring-ink" : "border-line"}`}
              >
                <input
                  type="radio"
                  name="kind"
                  value={k}
                  checked={kind === k}
                  onChange={() => setKind(k)}
                  className="sr-only"
                />
                {k === "stdio" ? "Local command" : "Remote URL"}
              </label>
            ))}
          </div>
        </fieldset>
        {kind === "stdio" ? (
          <>
            <Field label="Command">
              <input
                name="command"
                required
                placeholder="npx"
                className={`${inputClass} font-mono text-sm`}
              />
            </Field>
            <Field label="Arguments" hint="Separated by spaces. Pin versions, e.g. pkg@1.2.3">
              <input
                name="args"
                placeholder="-y @modelcontextprotocol/server-github@1.0.0"
                className={`${inputClass} font-mono text-sm`}
              />
            </Field>
          </>
        ) : (
          <div className="sm:col-span-2">
            <Field label="URL">
              <input
                name="url"
                type="url"
                required
                placeholder="https://mcp.example.com/mcp"
                className={`${inputClass} font-mono text-sm`}
              />
            </Field>
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit">Connect tool</Button>
          <Button type="button" variant="quiet" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}
