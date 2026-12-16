"use client";

import { MODELS, type Model } from "@aos/core/client";
import { Send } from "lucide-react";
import { useActionState, useRef } from "react";
import { messageAgent } from "@/lib/actions";
import { PasteImages } from "./paste-images";
import { Button, inputClass } from "./ui";

const LABEL: Record<Model, string> = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku" };

/** Tell the running agent something, and optionally move it to another model. */
export function MessageAgent({
  id,
  model,
  waiting,
  stage = "running",
}: {
  id: string;
  model: Model;
  /** A message already on its way. */
  waiting: string | null;
  /** Running, finished and waiting for your review, or merged. */
  stage?: "running" | "review" | "merged";
}) {
  const form = useRef<HTMLFormElement>(null);
  const [error, act, pending] = useActionState(async (_: string | null, data: FormData) => {
    const result = await messageAgent(id, data);
    if (!result) form.current?.reset();
    return result;
  }, null);
  return (
    <form ref={form} action={act} className="space-y-2 p-4">
      <textarea
        name="text"
        rows={2}
        placeholder={
          stage === "running"
            ? "Tell the agent something: a correction, an idea, a question…"
            : stage === "review"
              ? "Ask about the work, or ask for a change before you accept…"
              : "Ask about the work: why it's built this way, what isn't tested…"
        }
        aria-label="Message to the agent"
        className={`${inputClass} text-[13px]`}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
        }}
      />
      <PasteImages />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={pending}>
          <Send className="size-3.5" aria-hidden />
          {pending ? "Sending…" : "Send"}
        </Button>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          Model
          <select
            name="model"
            defaultValue={model}
            className="rounded-md bg-transparent py-0.5 text-xs ring-1 ring-line"
          >
            {MODELS.map((m) => (
              <option key={m} value={m}>
                {LABEL[m]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs text-muted">
        {waiting
          ? "Your message reaches the agent after its current action."
          : stage === "running"
            ? "It gets your message after its current action and carries on in the same session, remembering everything so far."
            : stage === "review"
              ? "The same agent wakes up with everything it did. It answers questions; for a change, it works on the same branch and you review again."
              : "The same agent wakes up with everything it did and answers. It's merged, so it won't change anything: start a new task for changes."}
      </p>
      {error && (
        <p role="alert" className="text-xs text-fail">
          {error}
        </p>
      )}
    </form>
  );
}
