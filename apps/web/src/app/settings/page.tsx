import { Suspense } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { Meta, PageHeader, Panel } from "@/components/ui";
import { getStatus } from "@/lib/data";
import { ago } from "@/lib/format";

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />
      <Suspense fallback={<Meta>Loading settings…</Meta>}>
        <Settings />
      </Suspense>
    </div>
  );
}

function Dot({ ok }: { ok: boolean }) {
  return (
    <span className={`size-2 shrink-0 rounded-full ${ok ? "bg-ok" : "bg-fail"}`} aria-hidden />
  );
}

function Cmd({ children }: { children: string }) {
  return <code className="select-all rounded bg-paper px-1.5 py-0.5 text-[13px]">{children}</code>;
}

async function Settings() {
  const s = await getStatus();
  return (
    <div className="space-y-8">
      <AutoRefresh ms={5000} />
      <Section
        title="Workers"
        about="Workers pick up queued tasks. Run one on this Mac, a VPS, or both."
      >
        {s.workers.length === 0 ? (
          <p className="text-sm">
            No worker running. Start one with <Cmd>npm run aos -- worker</Cmd>
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {s.workers.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <Dot ok={w.online} />
                <span className="font-medium">{w.host}</span>
                <span className="text-muted">{w.online ? `${w.running} running` : "Offline"}</span>
                <span className="ml-auto text-muted">Seen {ago(w.lastSeen)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Agent accounts"
        about="Each login has its own history and settings. Pick which one runs per task, or set defaults in area.yaml or project.yaml (narrowest wins). Agents use your subscription, never an API key."
      >
        <ul className="divide-y divide-line">
          {s.logins.map((l) => (
            <li
              key={`${l.agent}-${l.account}`}
              className="flex flex-wrap items-center gap-3 py-2.5 text-sm"
            >
              <Dot ok={l.loggedIn} />
              <span className="font-medium">
                {l.agent === "claude" ? "Claude" : "Codex"}: {l.account}
              </span>
              {l.email && <span className="text-muted">{l.email}</span>}
              {l.usedBy.length > 0 && (
                <span className="text-muted">used by {l.usedBy.join(", ")}</span>
              )}
              <span className="ml-auto">
                {l.loggedIn ? (
                  <span className="text-muted">Signed in</span>
                ) : (
                  <Cmd>{l.loginCommand}</Cmd>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        title="Phone alerts"
        about="Telegram messages when a plan needs you or a task finishes, with /stop and /approve."
      >
        <p className="flex items-center gap-3 text-sm">
          <Dot ok={s.telegram.configured} />
          {s.telegram.configured ? (
            "Telegram is set up. Run npm run aos -- bot to accept commands."
          ) : (
            <span>
              Not set up. Set <Cmd>AOS_TELEGRAM_TOKEN</Cmd> and <Cmd>AOS_TELEGRAM_CHAT_ID</Cmd>,
              then restart.
            </span>
          )}
        </p>
      </Section>

      <Section
        title="Memory health"
        about="Checked on every save: line limits and hidden characters that could smuggle instructions."
      >
        <p className="flex items-center gap-3 text-sm">
          <Dot ok={s.memoryIssues === 0} />
          {s.memoryIssues === 0
            ? "All memory files are within limits."
            : `${s.memoryIssues} issues. Run npm run aos -- memory lint for details.`}
        </p>
      </Section>

      <Section
        title="Data"
        about="Memory, task history and agent config all live in one folder you own."
      >
        <p className="text-sm">
          <Cmd>{s.home}</Cmd>
        </p>
      </Section>
    </div>
  );
}

function Section({
  title,
  about,
  children,
}: {
  title: string;
  about: string;
  children: React.ReactNode;
}) {
  return (
    <Panel className="grid gap-4 p-5 md:grid-cols-[16rem_1fr]">
      <div>
        <h2 className="text-[13px] font-semibold">{title}</h2>
        <p className="text-sm text-muted">{about}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </Panel>
  );
}
