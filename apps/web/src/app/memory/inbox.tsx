import type { MemoryProposal } from "@aos/core";
import Link from "next/link";
import { Inline, Markdown } from "@/components/markdown";
import { Panel } from "@/components/ui";
import { toggleAutoSave } from "@/lib/actions";
import { ago } from "@/lib/format";
import { GroupActions, Suggestion } from "./suggestion";
import { UndoButton } from "./undo-button";

const SOURCE: Record<string, string> = {
  observed: "Seen in the task",
  you: "You said it",
  external: "Read in docs or web",
};

/** "web-app · wiki/auth.md", "Your profile", "Work area · shared/x.md" */
function where(p: MemoryProposal): string {
  const [level, ...rest] = p.target.split("/");
  const file = rest.join("/");
  if (level === "you") return "your profile (you.md)";
  if (level === "area")
    return `${p.domain === "work" ? "Work" : p.domain === "personal" ? "Personal" : p.domain} area · ${file}`;
  return `${p.project} · ${file}`;
}

/** A readable name for a suggested file: "Product spec", "Decision: Use Postgres". */
function title(p: MemoryProposal): string {
  const raw = /^#\s+(.+)$/m.exec(p.content)?.[1]?.trim();
  // "auto-mode-limits" reads as "Auto mode limits".
  const heading =
    raw && /^[\w-]+$/.test(raw) && raw.includes("-")
      ? raw.charAt(0).toUpperCase() + raw.slice(1).replaceAll("-", " ")
      : raw;
  const file = p.target.split("/").slice(1).join("/");
  if (file === "wiki/product.md") return "Product spec";
  if (file === "wiki/architecture.md") return "System design";
  if (file.startsWith("decisions/")) return `Decision: ${heading ?? file}`;
  if (file.startsWith("notes/")) return `Notes: ${heading ?? file}`;
  if (p.target === "you/you.md") return "About you";
  if (file === "index.md") return p.kind === "preference" ? "Project preference" : "Project notes";
  return heading ?? file;
}

/** Specs and designs first, then decisions, then the rest: the order you'd read them. */
function rank(p: MemoryProposal): number {
  if (p.target.endsWith("wiki/product.md")) return 0;
  if (p.target.endsWith("wiki/architecture.md")) return 1;
  if (p.target.includes("/decisions/")) return 2;
  return 3;
}

export function NeedsYou({
  items,
  taskTitles,
}: {
  items: MemoryProposal[];
  taskTitles: Record<string, string>;
}) {
  if (items.length === 0) return null;
  const groups = new Map<string, MemoryProposal[]>();
  for (const p of items) groups.set(p.taskId, [...(groups.get(p.taskId) ?? []), p]);

  return (
    <section aria-labelledby="needs-you" className="space-y-4">
      <div>
        <h2 id="needs-you" className="text-[15px] font-semibold">
          {items.length === 1 ? "1 file to review" : `${items.length} files to review`}
        </h2>
        <p className="text-sm text-muted">
          Nothing reaches your agents until you save it. Open a file to read it, edit it if you
          like, or save a whole group at once.
        </p>
      </div>
      {[...groups.entries()].map(([taskId, group]) => {
        const sorted = [...group].sort((a, b) => rank(a) - rank(b) || a.id - b.id);
        const first = sorted[0];
        return (
          <Panel key={taskId} className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-line bg-raised/40 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold">
                  <Link href={`/tasks/${taskId}`} className="hover:underline">
                    <Inline text={taskTitles[taskId] ?? taskId} />
                  </Link>
                </p>
                <p className="text-xs text-muted">
                  {first ? `${first.project} · ` : ""}
                  {group.length === 1 ? "1 file" : `${group.length} files`}
                  {first ? ` · ${ago(first.createdAt)}` : ""}
                </p>
              </div>
              <GroupActions ids={sorted.map((p) => p.id)} />
            </div>
            <ul className="divide-y divide-line">
              {sorted.map((p, i) => (
                <Suggestion
                  key={p.id}
                  id={p.id}
                  title={title(p)}
                  path={where(p)}
                  replace={Boolean(p.replace)}
                  content={p.content}
                  note={[SOURCE[p.source], ...p.reviewReasons].filter(Boolean).join(" · ")}
                  canAlways={p.kind === "preference" && p.target.startsWith("project/")}
                  defaultOpen={i === 0 && group.length <= 3}
                  preview={<Markdown>{p.content}</Markdown>}
                />
              ))}
            </ul>
          </Panel>
        );
      })}
    </section>
  );
}

/** The memory file a suggestion lands in, as the Memory browser names it. */
function filePath(p: MemoryProposal): string {
  const [level, ...rest] = p.target.split("/");
  const file = rest.join("/");
  if (level === "you") return "core/you.md";
  if (level === "area") return `domains/${p.domain}/${file}`;
  return `domains/${p.domain}/projects/${p.project}/${file}`;
}

export function RecentlySaved({ items }: { items: MemoryProposal[] }) {
  return (
    <Panel className="p-5">
      <h2 className="text-[13px] font-semibold">Recently saved</h2>
      <p className="mb-3 text-sm text-muted">
        What you saved, and small notes agents saved on their own. Open or undo any of them.
      </p>
      {items.length === 0 ? (
        <p className="text-sm text-muted">Nothing yet. Files you save show up here.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <Link
                  href={`/memory?file=${encodeURIComponent(filePath(p))}#file`}
                  className="block truncate text-sm font-medium hover:underline"
                >
                  {title(p)}
                </Link>
                <p className="truncate text-xs text-muted">
                  {where(p)} · {p.status === "auto" ? "saved by the agent" : "saved by you"} ·{" "}
                  {ago(p.createdAt)}
                </p>
              </div>
              <UndoButton id={p.id} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function MemoryRules({
  projects,
}: {
  projects: { domain: string; project: string; autoSave: boolean }[];
}) {
  return (
    <Panel className="p-5">
      <h2 className="text-[13px] font-semibold">How agents remember</h2>
      <p className="mb-3 text-sm text-muted">
        Agents suggest; fixed rules decide what saves without asking. Anything about you, a whole
        area, decisions, outside sources or risky words always waits for you.
      </p>
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link
          href="/memory?file=core%2Fmemory-guide.md#file"
          className="rounded-lg px-3 py-1.5 font-semibold ring-1 ring-line hover:bg-paper"
        >
          Edit what agents remember
        </Link>
        <Link
          href="/memory?file=core%2Fmemory-policy.yaml#file"
          className="rounded-lg px-3 py-1.5 font-semibold ring-1 ring-line hover:bg-paper"
        >
          Edit auto-save rules
        </Link>
      </div>
      <ul className="divide-y divide-line">
        {projects.map((p) => (
          <li
            key={`${p.domain}/${p.project}`}
            className="flex items-center justify-between gap-3 py-2"
          >
            <span className="text-sm">
              {p.project} <span className="text-muted">{p.domain}</span>
            </span>
            <form action={toggleAutoSave.bind(null, p.domain, p.project, !p.autoSave)}>
              <button
                type="submit"
                role="switch"
                aria-checked={p.autoSave}
                aria-label={`Auto-save for ${p.project}`}
                className={`relative h-6 w-11 rounded-full transition ${p.autoSave ? "bg-ok" : "bg-line"}`}
              >
                <span
                  className={`absolute top-0.5 size-5 rounded-full bg-surface shadow transition-all ${p.autoSave ? "left-[22px]" : "left-0.5"}`}
                />
              </button>
            </form>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">Switch = auto-save for that project.</p>
    </Panel>
  );
}
