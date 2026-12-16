"use client";

import { ChevronRight, FileText, Pencil } from "lucide-react";
import { type ReactNode, useActionState, useState } from "react";
import { Button, inputClass } from "@/components/ui";
import {
  approveProposal,
  approveProposals,
  makeAlways,
  rejectProposal,
  rejectProposals,
} from "@/lib/actions";

/**
 * One suggested memory file: a row you open to read it rendered, then save, edit or dismiss.
 * The rendered preview comes from the server, so diagrams draw the same as everywhere else.
 */
export function Suggestion({
  id,
  title,
  path,
  replace,
  content,
  note,
  canAlways,
  defaultOpen,
  preview,
}: {
  id: number;
  title: string;
  path: string;
  replace: boolean;
  content: string;
  /** Why it waits for you, in one line. */
  note: string;
  canAlways: boolean;
  defaultOpen: boolean;
  preview: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [editing, setEditing] = useState(false);

  return (
    <li className="group/item">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-raised/60"
      >
        <ChevronRight
          className={`size-4 shrink-0 text-faint transition-transform ${open ? "rotate-90" : ""}`}
          aria-hidden
        />
        <FileText className="size-4 shrink-0 text-muted" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold">{title}</span>
          <span className="block truncate font-mono text-[11px] text-faint">{path}</span>
        </span>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${replace ? "bg-signal/10 text-signal ring-signal/30" : "bg-ok/10 text-ok ring-ok/30"}`}
        >
          {replace ? "Replaces file" : "New"}
        </span>
      </button>

      {open && (
        <form action={approveProposal.bind(null, id)} className="space-y-3 px-4 pb-4 pl-11">
          <p className="text-xs text-muted">{note}</p>
          {editing ? (
            <textarea
              name="content"
              aria-label={`Edit ${title}`}
              defaultValue={content}
              rows={Math.min(24, content.split("\n").length + 2)}
              className={`${inputClass} font-mono text-[12px] leading-relaxed`}
              // biome-ignore lint/a11y/noAutofocus: opened on purpose by pressing Edit
              autoFocus
            />
          ) : (
            <div className="max-h-[32rem] overflow-auto rounded-lg border border-line bg-canvas/60 px-5 py-4">
              {preview}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="signal" size="sm">
              {editing ? "Save my version" : "Save"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setEditing(!editing)}
            >
              <Pencil className="size-3.5" aria-hidden />
              {editing ? "Preview" : "Edit"}
            </Button>
            {canAlways && (
              <Button
                variant="secondary"
                size="sm"
                formAction={makeAlways.bind(null, id)}
                title="Add it to the project's always list: every task must prove it"
              >
                Check on every task
              </Button>
            )}
            <Button
              variant="quiet"
              size="sm"
              className="ml-auto"
              formAction={rejectProposal.bind(null, id)}
            >
              Dismiss
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

/** Save or dismiss every suggestion in a group at once. */
export function GroupActions({ ids }: { ids: number[] }) {
  const [error, saveAll, saving] = useActionState(() => approveProposals(ids), null);
  const [, dismissAll, dismissing] = useActionState(() => rejectProposals(ids), null);
  const busy = saving || dismissing;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {error && (
        <p role="alert" className="text-xs text-fail">
          {error}
        </p>
      )}
      <form action={dismissAll}>
        <Button variant="quiet" size="sm" disabled={busy}>
          {dismissing ? "Dismissing…" : "Dismiss all"}
        </Button>
      </form>
      <form action={saveAll}>
        <Button variant="signal" size="sm" disabled={busy}>
          {saving ? "Saving…" : ids.length === 1 ? "Save" : `Save all ${ids.length}`}
        </Button>
      </form>
    </div>
  );
}
