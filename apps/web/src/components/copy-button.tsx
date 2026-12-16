"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** Copy a command to the clipboard; shows a tick for a moment. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={`${label}: ${text}`}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="grid size-7 shrink-0 place-items-center rounded-md text-faint transition hover:bg-raised hover:text-ink"
    >
      {done ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
    </button>
  );
}

/** A shell command in a box with a copy button. */
export function CommandLine({ cmd }: { cmd: string }) {
  return (
    <div className="flex items-center gap-1 rounded-lg border border-line bg-canvas/70 py-1 pl-3 pr-1">
      <code className="min-w-0 flex-1 truncate font-mono text-xs">{cmd}</code>
      <CopyButton text={cmd} />
    </div>
  );
}
