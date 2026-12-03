# Agentic OS repo

- npm workspaces: `packages/core` (engine, CLI, Node-only) and `apps/web` (Next.js 16 dashboard).
- Core runs as TypeScript directly on Node 26: erasable syntax only, local imports end in `.ts`.
- Browser code imports `@aos/core/client` only; `@aos/core` pulls in Node APIs.
- Before finishing: `npm run lint && npm run typecheck && npm test`.
- Next.js here differs from older versions: read `node_modules/next/dist/docs/` before changing web code.
