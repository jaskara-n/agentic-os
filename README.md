# Agentic OS

A personal control plane for running AI coding agents (Claude Code, Codex) on many tasks at once, with
shared, scoped memory and you in charge of anything risky.

```
apps/web        Next.js dashboard: overview, tasks, projects, scopes, memory, tools, metrics, evals, settings
packages/core   Engine + `aos` CLI: task store, memory, compile, runners, worker, alerts, evals
```

Both share one SQLite database in `$AOS_HOME` (default `~/agentic-os`). Design docs live in the
handoff bundle (`docs/`, 10 pages).

## Quick start

```sh
npm install
npm run aos -- init                                   # memory folders: core/, domains/work, domains/personal
npm run aos -- login work claude                      # per-domain login, so work and personal never mix
npm run aos -- project add work my-app ~/code/my-app --check "npm test"
npm run aos -- worker                                 # runs queued tasks
npm run dev                                           # dashboard on http://localhost:3000
```

Create tasks in the dashboard or with `npm run aos -- task add work/my-app "Fix the flaky login test" --loop 5`.

## How a task runs

1. A worker claims the task and creates a git worktree on branch `agent/<id>`.
2. Memory is compiled into the agent's files (`AGENTS.md`, `CLAUDE.md` = `@AGENTS.md`), never committed.
3. The agent runs on your own login, sandboxed, with repo hooks and repo MCP servers ignored.
4. Optional plan gate: the agent writes a short plan and waits for your approval.
5. The done-check (a command the agent can't edit) decides when it's finished. Loops stop on budget,
   max rounds, no progress, or when you press Stop.
6. Nothing is merged automatically: review the branch.

## Development

```sh
npm run lint        # Biome
npm run typecheck   # tsc (core) + next typegen/tsc (web)
npm test            # Vitest (core)
```

Node 26 runs the TypeScript in `packages/core` directly; there is no build step for the engine.
