"use client";

import type { Wrap } from "@aos/core/client";
import { type KeyboardEvent, useActionState } from "react";
import { PasteImages } from "@/components/paste-images";
import { Button, inputClass } from "@/components/ui";
import { converse } from "@/lib/actions";

const WRAP_LABEL: Record<Wrap, string> = {
  spec: "Write spec",
  design: "Write design",
  notes: "Save notes",
  tasks: "Plan tasks",
};

/**
 * Your turn in a conversation: reply, or ask it to write something. What you type goes along
 * with whichever button you press. Cmd/Ctrl+Enter sends.
 */
export function Composer({ id, primary }: { id: string; primary: Wrap | null }) {
  const [error, action, pending] = useActionState(converse.bind(null, id), null);
  const others = (Object.keys(WRAP_LABEL) as Wrap[]).filter((w) => w !== primary);

  const sendOnShortcut = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      const send = e.currentTarget.form?.querySelector<HTMLButtonElement>('[value="say"]');
      e.currentTarget.form?.requestSubmit(send ?? undefined);
    }
  };

  return (
    <form action={action} className="space-y-3">
      <textarea
        name="message"
        rows={4}
        aria-label="Your reply"
        placeholder="Reply, add anything you forgot, or just press a button below."
        onKeyDown={sendOnShortcut}
        className={`${inputClass} text-[13px]`}
        disabled={pending}
      />
      <PasteImages />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" name="intent" value="say" variant="signal" disabled={pending}>
          {pending ? "Sending…" : "Send"}
        </Button>
        {primary && (
          <Button type="submit" name="intent" value={primary} variant="primary" disabled={pending}>
            {WRAP_LABEL[primary]}
          </Button>
        )}
        {others.map((w) => (
          <Button
            key={w}
            type="submit"
            name="intent"
            value={w}
            variant="secondary"
            disabled={pending}
          >
            {WRAP_LABEL[w]}
          </Button>
        ))}
        <Button
          type="submit"
          name="intent"
          value="end"
          variant="quiet"
          className="ml-auto"
          disabled={pending}
        >
          End
        </Button>
      </div>
      <p className="text-xs text-muted">
        <kbd className="font-sans">⌘ Enter</kbd> sends. Written files wait for you on the Memory
        page; nothing is saved without you.
      </p>
      {error && (
        <p role="alert" className="text-sm text-fail">
          {error}
        </p>
      )}
    </form>
  );
}
