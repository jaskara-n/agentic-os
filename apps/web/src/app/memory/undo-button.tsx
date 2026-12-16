"use client";

import { useActionState } from "react";
import { undoSuggestion } from "@/lib/actions";

export function UndoButton({ id }: { id: number }) {
  const [error, undo, pending] = useActionState(() => undoSuggestion(id), null);
  return (
    <form action={undo} className="text-right">
      <button
        type="submit"
        disabled={pending}
        className="rounded-md px-2 py-1 text-sm font-semibold text-muted transition hover:bg-paper hover:text-ink disabled:opacity-50"
      >
        {pending ? "Undoing…" : "Undo"}
      </button>
      {error && <p className="max-w-56 text-xs text-fail">{error}</p>}
    </form>
  );
}
