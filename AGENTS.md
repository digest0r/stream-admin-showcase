# Working in this repository

What the project is: [README.md](README.md). Domain terms: [CONTEXT.md](CONTEXT.md). Settled decisions:
[docs/adr/](docs/adr/). Code style: [docs/coding-standards.md](docs/coding-standards.md).

`pnpm check`, `pnpm typecheck`, `pnpm test` and `pnpm build` must pass before a commit. `pnpm fix` repairs formatting.

- Worker tests run in workerd against a real local D1. Fake outbound HTTP with `fetchMock`; do not mock modules.
- Never log a secret, a stream key or an output address (it contains the key).
- Read configuration through the sections in `worker/src/config/`, never from raw `settings` rows.
- A module owns its tables and its routes. `<module>/index.ts` is what others import.
- Expected failures return `{ ok: false, … }`; throw only for bugs and upstream errors.
- Text for people is a notice (`shared/notices.ts`) in the Worker and an entry in `web/src/i18n/` in the dashboard, never a
  literal in a component. TypeScript fails when a language misses an entry.
- Nothing outside `worker/src/restream/` knows which media server is used.
