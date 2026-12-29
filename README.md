# Stream Admin

A dashboard and automation for scheduled live streams. It reads the schedule, rents a server shortly before the start,
sets up a restream to several destinations, goes live on time, notices when the video ends, and deletes the server.

This is a simplified version of a private tool I designed and run. The integrations that belong to that setup are
replaced with neutral ones, and everything the app talks to can be simulated on your computer. You can try a whole
stream without any account, paid server or real stream key.

![The Today screen while a stream is live](docs/screenshots/today-live.png)

## Try it

You need Node 24 and pnpm (`corepack enable`).

```sh
pnpm install
cp worker/.dev.vars.example worker/.dev.vars
echo "MASTER_KEY=$(openssl rand -base64 32)" >> worker/.dev.vars
pnpm dev:seed
pnpm dev
```

Open http://localhost:5173. The dashboard has five days of demo data. Then, in a second terminal:

```sh
pnpm demo:live
```

This plans a two-minute stream that starts in four minutes. Stay on **Today** and watch the automation rent a simulated
server, wait for it to boot, prepare the outputs, start the video, find out that it ended and delete the server.

## How it works

```mermaid
flowchart LR
  browser["Dashboard<br/>React"] -->|"JSON API"| worker["Worker<br/>Hono"]
  form["Another app"] -->|"HMAC-signed keys"| worker
  cron["Minute cron"] --> worker
  worker <--> d1[("D1")]
  worker -->|"rent, delete"| hetzner["Hetzner Cloud"]
  worker -->|"Cloudflare Tunnel"| media["Media server<br/>on the rented machine"]
  media -->|"RTMP"| out["Destinations"]
  worker -->|"alerts"| chat["Telegram, Slack"]
```

`simulator/` replaces Hetzner Cloud, the media server and the cron when you run it locally. The Worker uses the same code
paths as it does against the real services.

## Where to look

**Frontend** (`web/`, React 19, TypeScript, Vite, plain CSS)

- One folder per screen, and one typed API module per area in [`web/src/api/`](web/src/api). There is no state library: the
  server owns the state and the screens poll it ([`polling.ts`](web/src/ui/polling.ts)), pausing in a hidden tab.
- The Worker sends the [Today screen](web/src/today/Today.tsx) a ready view: the phase, the steps and which actions are
  allowed. The rules live in one place and the component only renders them.
- English and Slovak without a library ([`web/src/i18n/`](web/src/i18n)). English defines the type, so a missing
  translation is a compile error. The Worker sends messages as codes with parameters, and the dashboard words them in
  the reader's language.
- The [schedule](web/src/schedule/ScheduleTable.tsx) is edited in place like a spreadsheet and has its own layout on
  narrow screens.

**Backend** (`worker/`, Cloudflare Workers, Hono, D1)

- [`events/`](worker/src/events) runs the day. Steps are idempotent and recorded, and a row lock stops overlapping ticks,
  so a missed or doubled minute does no harm ([ADR 2](docs/adr/0002-event-state-in-d1-with-a-minute-cron.md)).
- [`runs/sweep.ts`](worker/src/runs/sweep.ts) is the safety net against the most expensive bug, a forgotten server. It
  trusts the provider's list and not the database
  ([ADR 4](docs/adr/0004-one-active-run-and-a-hard-stop.md)).
- [`restream/backend.ts`](worker/src/restream/backend.ts) is a port, so another media server means one new adapter
  ([ADR 1](docs/adr/0001-the-worker-decides-the-server-only-streams.md)).
- Secrets and stream keys are encrypted with AES-GCM
  ([ADR 5](docs/adr/0005-secrets-are-encrypted-in-d1.md)), and roles are enforced on the server
  ([ADR 6](docs/adr/0006-accounts-behind-cloudflare-access.md)).

The other decisions are in [`docs/adr/`](docs/adr), and the vocabulary is in [`CONTEXT.md`](CONTEXT.md).

## Checks

```sh
pnpm check       # Biome, plus this repository's own rules on module order and spacing
pnpm typecheck
pnpm test        # Worker tests run in workerd against a real local D1; only outbound HTTP is faked
pnpm build
```

CI runs all four. It does not deploy anything. `pnpm screenshots` retakes the pictures below from the live demo.

## Running it for real

[`worker/wrangler.toml`](worker/wrangler.toml) and [`infra/`](infra) (Terraform) hold example domains and IDs to replace.
The media server's HTTP API in this repository is a small made-up one, described by its
[adapter](worker/src/restream/media-server/index.ts) and the [simulator](simulator/media-server.ts), so a real
deployment needs an adapter for the media server you choose.

## Screens

| Schedule                                   | Videos                                        |
| ------------------------------------------ | --------------------------------------------- |
| ![Schedule](docs/screenshots/schedule.png) | ![Video library](docs/screenshots/videos.png) |
| **History**                                | **Setup**                                     |
| ![History](docs/screenshots/history.png)   | ![Setup](docs/screenshots/setup.png)          |
