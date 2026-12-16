"use client";

import { useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { Button, Panel } from "@/components/ui";
import { saveMemoryFile } from "@/lib/actions";

export function Editor({
  path,
  initial,
  cap,
}: {
  path: string;
  initial: string;
  cap: number | null;
}) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, start] = useTransition();
  const markdown = path.endsWith(".md");
  // Markdown opens as a readable page; Edit switches to the text.
  const [preview, setPreview] = useState(markdown);
  const lines = text.split("\n").length;
  const over = cap !== null && lines > cap;
  const dirty = text !== saved;

  const save = () =>
    start(async () => {
      await saveMemoryFile(path, text);
      setSaved(text);
    });

  return (
    <Panel className="flex min-h-[32rem] flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <p className="truncate text-sm font-medium">{path}</p>
        <div className="flex items-center gap-4">
          {markdown && (
            <Button variant="secondary" size="sm" onClick={() => setPreview((p) => !p)}>
              {preview ? "Edit" : "Preview"}
            </Button>
          )}
          <span
            className={`text-sm tabular-nums ${over ? "font-semibold text-fail" : "text-muted"}`}
          >
            {lines}
            {cap !== null && ` / ${cap} lines`}
          </span>
          <Button onClick={save} disabled={!dirty || pending}>
            {pending ? "Saving…" : dirty ? "Save changes" : "Saved"}
          </Button>
        </div>
      </div>
      {over && (
        <p className="border-b border-line bg-fail/10 px-5 py-2 text-sm text-fail">
          This file is over its limit. Always-loaded memory costs tokens on every turn; move details
          into a wiki page.
        </p>
      )}
      {preview ? (
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <Markdown className="max-w-[80ch]">{text}</Markdown>
        </div>
      ) : (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "s") {
              e.preventDefault();
              if (dirty) save();
            }
          }}
          spellCheck={false}
          aria-label={`Contents of ${path}`}
          className="flex-1 resize-none bg-transparent px-5 py-4 font-mono text-sm leading-relaxed outline-none"
        />
      )}
    </Panel>
  );
}
