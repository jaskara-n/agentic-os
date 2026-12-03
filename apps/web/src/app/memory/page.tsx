import { type MemoryFile, readMemoryFile } from "@aos/core";
import { capFor } from "@aos/core/client";
import Link from "next/link";
import { Suspense } from "react";
import { Meta, Panel } from "@/components/ui";
import { getMemoryFiles } from "@/lib/data";
import { Editor } from "./editor";

export default function MemoryPage({ searchParams }: PageProps<"/memory">) {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-4xl font-bold tracking-tight">Memory</h1>
        <p className="max-w-[65ch] text-muted">
          What your agents know. Files here are the source of truth, saved in git, and copied into
          each agent before a task starts.
        </p>
      </div>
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
  const files = await getMemoryFiles();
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
    <div className="grid gap-6 lg:grid-cols-[17rem_1fr]">
      <nav aria-label="Memory files" className="space-y-5">
        {group(files).map((g) => (
          <div key={g.title + g.hint}>
            <p className="font-display font-semibold">{g.title}</p>
            <p className="mb-1.5 text-[13px] text-muted">{g.hint}</p>
            <ul className="space-y-0.5">
              {g.files.map((f) => {
                const name = f.path
                  .split("/")
                  .slice(g.title === "You" ? 1 : g.hint.endsWith("project") ? 4 : 2)
                  .join("/");
                const cap = capFor(f.path);
                const over = cap !== null && f.lines > cap;
                return (
                  <li key={f.path}>
                    <Link
                      href={`/memory?file=${encodeURIComponent(f.path)}`}
                      aria-current={f.path === selected ? "page" : undefined}
                      className={`flex justify-between gap-2 rounded-md px-2 py-1 text-sm transition ${f.path === selected ? "bg-surface font-medium ring-1 ring-line" : "text-muted hover:text-ink"}`}
                    >
                      <span className="truncate">{name}</span>
                      <span className={`tabular-nums ${over ? "text-fail" : "text-muted/70"}`}>
                        {f.lines}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      {selected && (
        <Editor key={selected} path={selected} initial={content} cap={capFor(selected)} />
      )}
    </div>
  );
}
