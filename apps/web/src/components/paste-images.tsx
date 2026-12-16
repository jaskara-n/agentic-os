"use client";

import { ImagePlus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const MAX = 6;
const MAX_BYTES = 5 * 1024 * 1024;
const OK = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/**
 * Images for the form this sits in: paste (⌘V) or drop them anywhere on the form, or pick them.
 * They go with the form as `images`, and clear when the form resets.
 */
export function PasteImages() {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState<string | null>(null);

  const add = useCallback((list: FileList | File[]) => {
    const images = [...list].filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) return false;
    const kept = images.filter((f) => OK.includes(f.type) && f.size <= MAX_BYTES);
    setNote(
      kept.length < images.length ? "Skipped: only PNG, JPEG, GIF or WebP under 5 MB." : null,
    );
    setFiles((now) => [...now, ...kept].slice(0, MAX));
    return true;
  }, []);

  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const onPaste = (e: ClipboardEvent) => {
      if (e.clipboardData && add(e.clipboardData.files)) e.preventDefault();
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (e.dataTransfer && add(e.dataTransfer.files)) e.preventDefault();
    };
    const onReset = () => {
      setFiles([]);
      setNote(null);
    };
    form.addEventListener("paste", onPaste);
    form.addEventListener("dragover", onDragOver);
    form.addEventListener("drop", onDrop);
    form.addEventListener("reset", onReset);
    return () => {
      form.removeEventListener("paste", onPaste);
      form.removeEventListener("dragover", onDragOver);
      form.removeEventListener("drop", onDrop);
      form.removeEventListener("reset", onReset);
    };
  }, [add]);

  // The hidden input carries the files when the form is sent.
  useEffect(() => {
    if (!input.current) return;
    const transfer = new DataTransfer();
    for (const f of files) transfer.items.add(f);
    input.current.files = transfer.files;
  }, [files]);

  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(
    () => () => {
      for (const u of urls) URL.revokeObjectURL(u);
    },
    [urls],
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={input} type="file" name="images" multiple accept={OK.join(",")} hidden />
      {urls.map((url, i) => (
        <div key={url} className="relative">
          {/* biome-ignore lint/performance/noImgElement: a local preview, not a page image */}
          <img
            src={url}
            alt={`Pasted ${i + 1}`}
            className="size-14 rounded-md object-cover ring-1 ring-line"
          />
          <button
            type="button"
            aria-label={`Remove image ${i + 1}`}
            onClick={() => setFiles((now) => now.filter((_, j) => j !== i))}
            className="absolute -top-1.5 -right-1.5 rounded-full bg-ink p-0.5 text-paper"
          >
            <X className="size-3" aria-hidden />
          </button>
        </div>
      ))}
      {files.length < MAX && (
        <label className="flex cursor-pointer items-center gap-1 text-xs text-muted hover:text-ink">
          <ImagePlus className="size-3.5" aria-hidden />
          {files.length ? "Add image" : "Paste or drop images, or pick"}
          <input
            type="file"
            multiple
            accept={OK.join(",")}
            hidden
            onChange={(e) => {
              if (e.target.files) add(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {note && <span className="text-xs text-fail">{note}</span>}
    </div>
  );
}
