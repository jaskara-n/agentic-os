"use client";

import { ArrowRight, CornerDownLeft, Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { NAV } from "./sidebar";

interface Item {
  id: string;
  label: string;
  hint: string;
  href: string;
}

/** ⌘K: jump to any page or task, or start a new one, from the keyboard. */
export function CommandMenu({
  open,
  onClose,
  tasks,
}: {
  open: boolean;
  onClose: () => void;
  tasks: { id: string; title: string; status: string }[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      { id: "new", label: "New task", hint: "Action", href: "/tasks/new" },
      ...NAV.flatMap((g) =>
        g.links.map((l) => ({ id: l.href, label: l.label, hint: g.group, href: l.href })),
      ),
      { id: "/settings", label: "Settings", hint: "System", href: "/settings" },
      ...tasks.map((t) => ({
        id: t.id,
        label: t.title,
        hint: `Task ${t.id}`,
        href: `/tasks/${t.id}`,
      })),
    ];
    const q = query.trim().toLowerCase();
    return q
      ? all.filter((i) => `${i.label} ${i.hint}`.toLowerCase().includes(q))
      : all.slice(0, 14);
  }, [query, tasks]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setQuery("");
      setIndex(0);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  const go = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    router.push(item.href);
  };

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setIndex((i) => Math.min(i + 1, items.length - 1));
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setIndex((i) => Math.max(i - 1, 0));
        } else if (e.key === "Enter") {
          e.preventDefault();
          go(items[index]);
        }
      }}
      className="m-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-line-strong bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/40 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search className="size-4 text-faint" aria-hidden />
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          placeholder="Search pages and tasks…"
          aria-label="Search pages and tasks"
          className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
        />
      </div>
      <ul className="max-h-[50vh] overflow-y-auto p-1.5">
        {items.length === 0 && <li className="px-3 py-6 text-center text-muted">No matches</li>}
        {items.map((item, i) => (
          <li key={item.id}>
            <button
              type="button"
              onMouseEnter={() => setIndex(i)}
              onClick={() => go(item)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] ${i === index ? "bg-raised" : ""}`}
            >
              {item.id === "new" ? (
                <Plus className="size-4 text-brand" aria-hidden />
              ) : (
                <ArrowRight className="size-4 text-faint" aria-hidden />
              )}
              <span className="truncate font-medium">{item.label}</span>
              <span className="ml-auto shrink-0 text-xs text-faint">{item.hint}</span>
              {i === index && <CornerDownLeft className="size-3.5 text-faint" aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
