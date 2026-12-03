"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Overview" },
  { href: "/tasks", label: "Tasks" },
  { href: "/projects", label: "Projects" },
  { href: "/scopes", label: "Scopes" },
  { href: "/memory", label: "Memory" },
  { href: "/tools", label: "Tools" },
  { href: "/metrics", label: "Metrics" },
  { href: "/evals", label: "Evals" },
  { href: "/settings", label: "Settings" },
];

function isActive(path: string, href: string) {
  if (href === "/") return path === "/";
  if (href === "/tasks")
    return path === "/tasks" || (path.startsWith("/tasks/") && path !== "/tasks/new");
  return path.startsWith(href);
}

export function Nav() {
  const path = usePathname();
  return (
    <nav
      aria-label="Main"
      className="sticky top-0 z-20 flex shrink-0 flex-col border-line bg-paper/90 backdrop-blur lg:h-screen lg:w-56 lg:border-r"
    >
      <div className="flex items-center justify-between gap-3 px-5 py-4 lg:block">
        <Link href="/" className="font-display text-lg font-bold tracking-tight">
          Agentic OS
        </Link>
        <Link
          href="/tasks/new"
          className="rounded-lg bg-ink px-3.5 py-1.5 text-sm font-semibold text-paper hover:opacity-90 lg:mt-5 lg:flex lg:justify-center lg:py-2"
        >
          New task
        </Link>
      </div>
      <ul className="flex gap-1 overflow-x-auto border-b border-line px-3 pb-2 lg:flex-col lg:border-0 lg:px-3">
        {LINKS.map((l) => {
          const active = isActive(path, l.href);
          return (
            <li key={l.href}>
              <Link
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`block whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${active ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink"}`}
              >
                {l.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
