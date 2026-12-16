# Agentic OS

A personal control plane for running AI coding agents (Claude Code, Codex) on many tasks at once, with
shared, scoped memory and you in charge of anything risky.

```
apps/web        Next.js dashboard: overview, tasks, projects, scopes, memory, tools, metrics, evals, settings
packages/core   Engine + `aos` CLI: task store, memory, compile, runners, worker, alerts, evals
```

Both share one SQLite database in `$AOS_HOME` (default `~/agentic-os`). Design docs live in the
handoff bundle (`docs/`, 11 pages).

## Quick start

```sh
npm install
npm run aos -- init                                   # memory folders: core/, domains/work, domains/personal
npm run aos -- login claude                           # log in once (account "main"); add more: login claude team
npm run aos -- project add work my-app ~/code/my-app --check "npm test"
npm run aos -- worker                                 # runs queued tasks
npm run dev                                           # dashboard on http://localhost:3000
```

Create tasks in the dashboard or with `npm run aos -- task add work/my-app "Fix the flaky login test" --loop 5`.

More:

```sh
npm run aos -- task add work/my-app "A booking app for gyms" --interview   # questions → product spec
npm run aos -- task add work/my-app "How bookings and payments fit" --design # questions → diagrams + decisions
npm run aos -- task answer <id> "1. gym owners 2. no payments yet"
npm run aos -- account add claude glm --base-url https://api.z.ai/api/anthropic --model glm-4.6 --price 0.6,2.2
```

Every task also proves the `always:` lines in its project's `project.yaml` (or the area's
`area.yaml`). A reject reason becomes a memory suggestion you can save, or turn into an "always" check.

## How a task runs

1. A worker claims the task and creates a git worktree on branch `agent/<id>`.
2. Memory is compiled into the agent's files (`AGENTS.md`, `CLAUDE.md` = `@AGENTS.md`), never committed.
3. The agent runs on your own login, sandboxed, with repo hooks and repo MCP servers ignored.
4. Optional plan gate: the agent writes a short plan and waits for your approval.
5. The agent writes proof for each "Done when" item; an optional done-check (a command the agent can't edit) must pass too. Deleted files and edited tests are flagged. Loops stop on budget,
   max rounds, no progress, or when you press Stop.
6. Nothing is merged automatically: **Accept** merges the branch, **Reject** sends it back with your reason.
7. Talk to the agent any time with **Message the agent** on the task page: it gets your message at a safe point in
   the same session. After the task finishes it answers (and, before you accept, can change the work).

Models: Opus / Sonnet / Haiku per project, task or message; helpers default to Sonnet.

## Security defaults

- The dashboard listens on `127.0.0.1` only. To reach it from your phone or a VPS (Tailscale),
  run it with `-H 0.0.0.0` **and** set `AOS_DASHBOARD_TOKEN`; open `/?token=<value>` once to sign in.
- The dashboard can only edit memory documents (`.md`, `.yaml`), never `.git` or other files.
- The done-check runs code the agent wrote (e.g. its tests), so it gets an environment with
  provider keys, tokens and passwords removed.
- MCP server secrets go to `0600` files, never on a command line.
- Agents never write memory directly. They suggest; fixed rules in `memory-policy.yaml` auto-save small first-hand project notes (with Undo) and send anything about you, a whole area, decisions, outside sources or risky words to the Memory page for you. What agents suggest is steered by `memory-guide.md`. Every change is a git commit in `~/agentic-os`.
- Finished tasks' working copies are deleted automatically (the `agent/<id>` branch keeps the work); failed ones after 7 days.
- Accounts: each login (`main`, `team`, ...) is its own folder with its own history. Pick one per task, or set defaults with `accounts: { claude: team }` in `domains/<area>/area.yaml` or a project's `project.yaml` (task > project > area > main).
- Agent commits carry only your git identity: no co-author trailers or "Generated with" footers.

## Development

```sh
npm run lint        # Biome
npm run typecheck   # tsc (core) + next typegen/tsc (web)
npm test            # Vitest (core)
```

Node 26 runs the TypeScript in `packages/core` directly; there is no build step for the engine.
