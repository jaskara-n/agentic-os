import { type MemoryFile, readMemoryFile } from "@aos/core";
import { capFor } from "@aos/core/client";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Meta, PageHeader, Panel } from "@/components/ui";
import { getMemoryFiles, getMemoryInbox } from "@/lib/data";
import { Editor } from "./editor";
import { MemoryRules, NeedsYou, RecentlySaved } from "./inbox";

export default function MemoryPage({ searchParams }: PageProps<"/memory">) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Memory"
        description="What your agents know. Files here are the source of truth, saved in git, and copied into each agent before a task starts. Agents never write here directly: small first-hand notes save on their own (with undo), everything important waits for you."
      />
      <Suspense fallback={<Meta>Loading memory…</Meta>}>
        <MemoryBrowser searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

interface Group {
  title: string;
  hint: string;
  files: MemoryFile[];
}

/** Names a person reads: "Product spec", "Auto mode limits"; the real path shows on hover. */
const NAMED: Record<string, string> = {
  "you.md": "About you",
  "core.md": "Core rules",
  "memory-guide.md": "What agents remember",
  "memory-policy.yaml": "Auto-save rules",
  "domain.md": "Area notes",
  "index.md": "Project notes",
  "boot.md": "How to run it",
  "log.md": "Log",
  "project.yaml": "Project settings",
  "area.yaml": "Area settings",
  "wiki/product.md": "Product spec",
  "wiki/architecture.md": "System design",
};

function label(path: string): string {
  const parts = path.split("/");
  const projectFile = parts[2] === "projects" ? parts.slice(4).join("/") : (parts.at(-1) ?? path);
  const named = NAMED[projectFile] ?? NAMED[parts.at(-1) ?? ""];
  if (named) return named;
  const name = (parts.at(-1) ?? path)
    .replace(/\.(md|ya?ml)$/, "")
    .replace(/^\d{4}-\d{2}-\d{2}-/, "")
    .replaceAll("-", " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** A folder inside a group (Decisions, Wiki…), folded unless it holds the open file. */
function Section({
  heading,
  count,
  open,
  children,
}: {
  heading: string;
  count: number;
  open: boolean;
  children: React.ReactNode;
}) {
  if (!heading) return <>{children}</>;
  return (
    <details open={open} className="group/section">
      <summary className="mt-1.5 flex cursor-pointer list-none items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold text-faint hover:text-muted">
        <ChevronRight
          className="size-3 transition-transform group-open/section:rotate-90"
          aria-hidden
        />
        {heading}
        <span className="font-normal tabular-nums">{count}</span>
      </summary>
      {children}
    </details>
  );
}

/** A group's files: loose ones first, then one section per folder (Decisions, Wiki, Notes…). */
function sections(g: Group): { heading: string; files: MemoryFile[] }[] {
  const byFolder = new Map<string, MemoryFile[]>();
  for (const f of g.files) {
    const parts = f.path.split("/");
    const inner =
      parts[2] === "projects" ? parts.slice(4) : parts.slice(parts[0] === "core" ? 1 : 2);
    const folder = inner.length > 1 && !NAMED[inner.join("/")] ? (inner[0] ?? "") : "";
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), f]);
  }
  return [...byFolder.entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)))
    .map(([folder, files]) => ({
      heading: folder ? folder.charAt(0).toUpperCase() + folder.slice(1) : "",
      files: files.sort((a, b) => label(a.path).localeCompare(label(b.path))),
    }));
}

function group(files: MemoryFile[]): Group[] {
  const groups = new Map<string, Group>();
  const add = (key: string, title: string, hint: string, f: MemoryFile) => {
    const g = groups.get(key) ?? { title, hint, files: [] };
    g.files.push(f);
    groups.set(key, g);
  };
  for (const f of files) {
    const [root, domain, kind, project] = f.path.split("/");
    if (root === "core") add("core", "You", "Every task, both work and personal", f);
    else if (kind === "projects" && project)
      add(`${domain}/${project}`, project, `${domain} project`, f);
    else if (domain)
      add(
        domain,
        domain === "work" ? "Work" : domain === "personal" ? "Personal" : domain,
        "Every task in this area",
        f,
      );
  }
  return [...groups.values()];
}

async function MemoryBrowser({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [files, inbox] = await Promise.all([getMemoryFiles(), getMemoryInbox()]);
  const selected =
    typeof (await searchParams).file === "string"
      ? String((await searchParams).file)
      : files[0]?.path;

  if (files.length === 0) {
    return (
      <Panel className="p-6">
        <p className="font-semibold">No memory yet</p>
        <p className="text-sm text-muted">
          Run <code className="rounded bg-paper px-1.5 py-0.5">aos init</code> to create your memory
          folders.
        </p>
      </Panel>
    );
  }

  const content = selected ? readMemoryFile(selected) : "";
  return (
    <div className="space-y-10">
      <NeedsYou items={inbox.pending} taskTitles={inbox.taskTitles} />
      <div className="grid gap-6 lg:grid-cols-2">
        <RecentlySaved items={inbox.saved} />
        <MemoryRules projects={inbox.projects} />
      </div>
      <div id="file" className="grid scroll-mt-6 gap-6 lg:grid-cols-[17rem_1fr]">
        <nav aria-label="Memory files" className="space-y-5">
          {group(files).map((g) => (
            <details
              key={g.title + g.hint}
              open={g.files.some((f) => f.path === selected)}
              className="group/area"
            >
              <summary className="flex cursor-pointer list-none items-start gap-2 rounded-md px-1 py-1 hover:bg-raised/50">
                <ChevronRight
                  className="mt-1 size-3.5 shrink-0 text-faint transition-transform group-open/area:rotate-90"
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{g.title}</span>
                  <span className="block text-[13px] text-muted">{g.hint}</span>
                </span>
                <span className="mt-0.5 text-xs tabular-nums text-faint">{g.files.length}</span>
              </summary>
              <ul className="mt-1 mb-2 space-y-0.5 pl-4">
                {sections(g).map(({ heading, files: list }) => (
                  <li key={heading || "main"}>
                    <Section
                      heading={heading}
                      count={list.length}
                      open={!heading || list.some((f) => f.path === selected)}
                    >
                      <ul className="space-y-0.5">
                        {list.map((f) => {
                          const cap = capFor(f.path);
                          const over = cap !== null && f.lines > cap;
                          return (
                            <li key={f.path}>
                              <Link
                                href={`/memory?file=${encodeURIComponent(f.path)}#file`}
                                title={f.path}
                                aria-current={f.path === selected ? "page" : undefined}
                                className={`flex justify-between gap-2 rounded-md px-2 py-1 text-sm transition ${f.path === selected ? "bg-surface font-medium ring-1 ring-line" : "text-muted hover:text-ink"}`}
                              >
                                <span className="truncate">{label(f.path)}</span>
                                <span
                                  className={`tabular-nums ${over ? "text-fail" : "text-muted/70"}`}
                                  title={`${f.lines} lines`}
                                >
                                  {f.lines}
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </Section>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </nav>
        {selected && (
          <Editor key={selected} path={selected} initial={content} cap={capFor(selected)} />
        )}
      </div>
    </div>
  );
}
