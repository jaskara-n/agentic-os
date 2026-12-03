# @aos/core

Engine and CLI for the agentic OS. Runs on Node 26 directly from `.ts` (no build step). State lives in
`AOS_HOME` (default `~/agentic-os`).

## Modules (`src/`)

| Module              | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `paths.ts`          | Where everything lives under `AOS_HOME`                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `tasks/`            | Task types and the SQLite task store (shared with the dashboard)                                                                                                                                                                                                                                                                                                                                                                                                  |
| `memory/init.ts`    | `initHome()` creates `core/` and `domains/{work,personal}/` (each a git repo); `addProject()` creates a project folder. Never overwrites                                                                                                                                                                                                                                                                                                                          |
| `memory/project.ts` | Loads and validates `project.yaml` (repo, default agent, default check); lists domains/projects                                                                                                                                                                                                                                                                                                                                                                   |
| `memory/lint.ts`    | Line caps (core 40, you 50, domain 30, index 100, others 200, always-loaded 200) and hidden-Unicode scan                                                                                                                                                                                                                                                                                                                                                          |
| `memory/files.ts`   | Safe read/write/list of memory files                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `compile.ts`        | Per-domain agent config: `CLAUDE.md` / `AGENTS.md` from core + you + domain, built-in memory off, Claude sandbox on and failing closed. Per worktree: git-excluded `AGENTS.md` + `CLAUDE.md` (`@AGENTS.md`), or the project context as a prompt prefix when the repo has its own `AGENTS.md`. Also area rules → `.claude/rules/`, inherited skills → `.claude/skills/` + `.agents/skills/` (git-excluded, tracked files win), MCP servers → `<worktree>.mcp.json` |
| `tools.ts`          | Skills (`<scope>/skills/<name>/SKILL.md`, frontmatter `name`/`description`) and MCP servers (`<scope>/mcp.json`, validated, one name per server across scopes) for scopes `core`, `<domain>`, `<domain>/<project>`                                                                                                                                                                                                                                                |
| `scope.ts`          | `previewContext()`: layers core → you → domain → shared → project → area, inherited skills/MCP servers, and the exact always-loaded text (same functions `compile.ts` writes with)                                                                                                                                                                                                                                                                                |
| `status.ts`         | `systemStatus()` (workers online = heartbeat within 30s, per-domain logins by file heuristic, Telegram, memory issues) and `evalHistory()`                                                                                                                                                                                                                                                                                                                        |
| `workspace.ts`      | Git worktree per task on `agent/<id>`, diff summary + hash (no-progress detection), changed/deleted test file detection                                                                                                                                                                                                                                                                                                                                           |
| `runners/`          | `Runner` interface plus `claude -p` and `codex exec` adapters: per-domain config dir, stray API keys scrubbed, JSON stream parsed for activity, cost and tokens. Task MCP servers: Claude `--mcp-config` + `--strict-mcp-config`; Codex `-c mcp_servers={...}` (stdio and HTTP; SSE skipped; merged with the domain `config.toml`)                                                                                                                                |
| `check.ts`          | Runs the done-check with `sh -c` and a timeout                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `engine.ts`         | `runTask()`: optional plan gate, then run → check → repeat, with stop, budget, no-progress and max-iteration limits. Never merges                                                                                                                                                                                                                                                                                                                                 |
| `worker.ts`         | Claims queued tasks and runs N at a time; heartbeats to the `workers` table every 5s                                                                                                                                                                                                                                                                                                                                                                              |
| `notify/`           | Console and Telegram notifiers; Telegram bot (`/list`, `/status`, `/stop`, `/approve`), obeying one chat only                                                                                                                                                                                                                                                                                                                                                     |
| `evals.ts`          | Runs `AOS_HOME/evals/*.yaml` k times each and reports pass^k, cost and time; each result is saved to `eval_runs`                                                                                                                                                                                                                                                                                                                                                  |
| `cli/main.ts`       | The `aos` command                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## CLI

```sh
npm run aos -- <command>          # from the repo root

aos init
aos project add work api ~/code/api --agent codex --check "npm test"
aos compile [domain]
aos login work claude             # log in once per domain and agent
aos memory lint

aos task add work/api "fix the login redirect" [--agent codex] [--loop [n]] [--plan] [--check cmd] [--budget usd] [--title t]
aos task list
aos task show <id>
aos task approve <id>             # after a --plan task has written its plan
aos task stop <id>
aos task clean <id>               # remove the worktree; the branch stays for review

aos worker [-c 2]
aos bot                           # needs AOS_TELEGRAM_TOKEN and AOS_TELEGRAM_CHAT_ID
aos eval [name]
```

Eval spec (`AOS_HOME/evals/login.yaml`):

```yaml
name: login-redirect
domain: work
project: api
agent: claude
goal: Fix the redirect after login so users land on /dashboard.
check: npm test -- login
runs: 3
```

## Development

```sh
npx tsc --noEmit -p packages/core
(cd packages/core && npx vitest run)
npx biome check packages/core
```
