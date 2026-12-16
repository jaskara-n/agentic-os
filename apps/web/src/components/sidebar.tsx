"use client";

import {
  Activity,
  BarChart3,
  Brain,
  FlaskConical,
  FolderGit2,
  Home,
  Layers,
  ListTodo,
  Menu,
  Plus,
  Search,
  Settings,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ShellData } from "@/lib/data";
import { CommandMenu } from "./command-menu";
import { Kbd } from "./ui";

type Badge = "needsYou" | "running" | "memoryPending";

export const NAV: {
  group: string;
  links: { href: string; label: string; icon: typeof Home; badge?: Badge }[];
}[] = [
  {
    group: "Work",
    links: [
      { href: "/", label: "Overview", icon: Home, badge: "needsYou" },
      { href: "/tasks", label: "Tasks", icon: ListTodo, badge: "running" },
      { href: "/projects", label: "Projects", icon: FolderGit2 },
    ],
  },
  {
    group: "Knowledge",
    links: [
      { href: "/memory", label: "Memory", icon: Brain, badge: "memoryPending" },
      { href: "/scopes", label: "Scopes", icon: Layers },
      { href: "/tools", label: "Tools", icon: Wrench },
    ],
  },
  {
    group: "Insights",
    links: [
      { href: "/metrics", label: "Metrics", icon: BarChart3 },
      { href: "/evals", label: "Evals", icon: FlaskConical },
    ],
  },
];

export function isActive(path: string, href: string) {
  if (href === "/") return path === "/";
  if (href === "/tasks")
    return path === "/tasks" || (path.startsWith("/tasks/") && path !== "/tasks/new");
  return path.startsWith(href);
}

/** Brand mark: three run tracks, the top one live. */
export function Logo() {
  return (
    <span className="grid size-7 place-items-center rounded-lg bg-ink shadow-sm">
      <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
        <rect x="2" y="3" width="12" height="2.2" rx="1.1" className="fill-brand" />
        <rect
          x="2"
          y="6.9"
          width="8"
          height="2.2"
          rx="1.1"
          className="fill-canvas"
          opacity="0.85"
        />
        <rect
          x="2"
          y="10.8"
          width="10"
          height="2.2"
          rx="1.1"
          className="fill-canvas"
          opacity="0.5"
        />
      </svg>
    </span>
  );
}

function CountBadge({ kind, value }: { kind: Badge; value: number }) {
  if (value <= 0) return null;
  const tone =
    kind === "needsYou"
      ? "bg-signal text-[#1d1403]"
      : kind === "running"
        ? "bg-live/15 text-live"
        : "bg-brand/15 text-brand";
  return (
    <span
      className={`ml-auto min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold tabular-nums leading-5 ${tone}`}
    >
      {value}
    </span>
  );
}

export function Sidebar({ data }: { data: ShellData }) {
  const path = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing =
        target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMenuOpen((o) => !o);
      } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === "c") {
        e.preventDefault();
        router.push("/tasks/new");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        aria-label="Main"
        className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-surface/70 backdrop-blur lg:flex"
      >
        <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
          <Logo />
          <span className="text-[15px] font-semibold tracking-tight">Agentic OS</span>
        </div>
        <div className="space-y-1.5 px-3">
          <Link
            href="/tasks/new"
            className="flex h-8 items-center gap-2 rounded-lg bg-ink px-3 text-[13px] font-semibold text-canvas shadow-sm transition hover:opacity-90"
          >
            <Plus className="size-4" aria-hidden />
            New task
            <span className="ml-auto rounded border border-canvas/25 px-1 text-[11px] font-medium text-canvas/70">
              C
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="flex h-8 w-full items-center gap-2 rounded-lg border border-line px-3 text-[13px] text-faint transition hover:border-line-strong hover:text-muted"
          >
            <Search className="size-4" aria-hidden />
            Search
            <span className="ml-auto flex gap-0.5">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
        </div>
        <nav className="mt-4 flex-1 space-y-5 overflow-y-auto px-3">
          {NAV.map((g) => (
            <div key={g.group}>
              <p className="px-2 pb-1 text-[11px] font-medium text-faint">{g.group}</p>
              <ul className="space-y-0.5">
                {g.links.map((l) => {
                  const active = isActive(path, l.href);
                  const Icon = l.icon;
                  return (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        aria-current={active ? "page" : undefined}
                        className={`flex h-8 items-center gap-2.5 rounded-lg px-2 text-[13px] font-medium transition ${active ? "bg-raised text-ink" : "text-muted hover:bg-raised/60 hover:text-ink"}`}
                      >
                        <Icon
                          className={`size-4 ${active ? "text-brand" : "text-faint"}`}
                          aria-hidden
                        />
                        {l.label}
                        {l.badge && <CountBadge kind={l.badge} value={data[l.badge]} />}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="space-y-0.5 border-t border-line p-3">
          <Link
            href="/settings"
            aria-current={isActive(path, "/settings") ? "page" : undefined}
            className={`flex h-8 items-center gap-2.5 rounded-lg px-2 text-[13px] font-medium transition ${isActive(path, "/settings") ? "bg-raised text-ink" : "text-muted hover:bg-raised/60 hover:text-ink"}`}
          >
            <Settings className="size-4 text-faint" aria-hidden />
            Settings
          </Link>
          <Link
            href="/settings"
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-muted hover:text-ink"
          >
            <span
              className={`size-2 rounded-full ${data.workerOnline ? "live-dot bg-ok" : "bg-fail"}`}
              aria-hidden
            />
            {data.workerOnline ? "Worker online" : "No worker running"}
            <Activity className="ml-auto size-3.5 text-faint" aria-hidden />
          </Link>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-2.5 border-b border-line bg-surface/85 px-4 py-2.5 backdrop-blur lg:hidden">
        <Logo />
        <span className="font-semibold tracking-tight">Agentic OS</span>
        <span
          className={`ml-1 size-2 rounded-full ${data.workerOnline ? "live-dot bg-ok" : "bg-fail"}`}
          title={data.workerOnline ? "Worker online" : "No worker running"}
        />
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Search"
          className="ml-auto grid size-9 place-items-center rounded-lg text-muted hover:bg-raised"
        >
          <Search className="size-[18px]" />
        </button>
      </header>

      {/* Mobile tab bar */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface/90 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        {[
          { href: "/", label: "Home", icon: Home, badge: data.needsYou },
          { href: "/tasks", label: "Tasks", icon: ListTodo, badge: data.running },
        ].map((l) => (
          <TabLink key={l.href} {...l} active={isActive(path, l.href)} />
        ))}
        <Link href="/tasks/new" aria-label="New task" className="grid place-items-center">
          <span className="grid size-11 place-items-center rounded-2xl bg-ink text-canvas shadow-md">
            <Plus className="size-5" />
          </span>
        </Link>
        <TabLink
          href="/memory"
          label="Memory"
          icon={Brain}
          badge={data.memoryPending}
          active={isActive(path, "/memory")}
        />
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted"
        >
          <Menu className="size-5" />
          More
        </button>
      </nav>

      <CommandMenu open={menuOpen} onClose={() => setMenuOpen(false)} tasks={data.recent} />
    </>
  );
}

function TabLink({
  href,
  label,
  icon: Icon,
  badge,
  active,
}: {
  href: string;
  label: string;
  icon: typeof Home;
  badge: number;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${active ? "text-ink" : "text-muted"}`}
    >
      <Icon className={`size-5 ${active ? "text-brand" : ""}`} />
      {label}
      {badge > 0 && (
        <span className="absolute right-[calc(50%-18px)] top-1 min-w-4 rounded-full bg-signal px-1 text-center text-[10px] font-bold leading-4 text-[#1d1403]">
          {badge}
        </span>
      )}
    </Link>
  );
}
