import { env, fetchMock } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readConfig } from "../src/config";
import type { Bindings } from "../src/env";
import { zonedEpoch, zonedParts } from "../src/events/day";
import { type Clock, driveDay, runTick } from "../src/events/engine";
import app from "../src/index";
import { meterD1 } from "./d1-meter";
import { installMediaServer, MEDIA_PASSWORD, media } from "./media-server-fake";
import { setSecret, setSetting } from "./settings-helper";

/**
 * D1 row budgets. The Free plan allows 5M rows read and 100k written a day;
 * a tick runs 1,440 times a day and an open Today tab polls every 10–60 s. Each case runs against a quarter of history
 * so a query that scans a whole table shows up here, not on the bill.
 */
// Measured when written: idle tick 7 read, live tick 18 read / 2 written, poll 60, incremental poll 20.
const BUDGET = {
  idleTick: { read: 10 },
  liveTick: { read: 30, written: 5 },
  poll: { read: 70 },
  incrementalPoll: { read: 25 },
};

const TZ = "Europe/Bratislava";
const HISTORY_DAYS = 90;
const EVENTS_PER_RUN = 40;
const bindings = env as Bindings;

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
  installMediaServer();
});

beforeEach(async () => {
  media.reset();
  media.prepare();

  for (const table of ["stream_events", "run_events", "runs", "stream_keys", "secrets", "settings", "profile_settings"])
    await env.DB.prepare(`DELETE FROM ${table}`).run();

  await setSecret("media.password", MEDIA_PASSWORD);

  await setSetting("stream.auto_mode", "true");
  await setSetting("stream.timezone", TZ);
});

describe("D1 row budgets", () => {
  it("an idle tick (the day is over, nothing running) reads a handful of rows", async () => {
    const date = "2026-11-20";
    await seedHistory(date);

    await env.DB.prepare("INSERT INTO stream_events (date, status, finished_at) VALUES (?, 'NO_STREAM', ?)")
      .bind(date, `${date}T10:00:00.000Z`)
      .run();

    const meter = meterD1(env.DB);

    // Minute 3: not a periodic sweep minute, and no run has ended within the hour.
    await runTick({ ...bindings, DB: meter.db }, clockAt(zonedEpoch(date, "23:03", TZ)));

    expect(meter.read).toBeLessThanOrEqual(BUDGET.idleTick.read);
    expect(meter.written).toBe(0);
  });

  it("a tick watching the live video stays inside its budget", async () => {
    const date = "2026-11-20";
    await seedHistory(date);

    await env.DB.prepare("INSERT INTO runs (id, date, state, server_id) VALUES ('r1', ?, 'READY', '4242')")
      .bind(date)
      .run();

    await env.DB.prepare(
      `INSERT INTO stream_events (date, status, start_time, video_name, playlist_file_id, failover_file_id, run_id,
         done_steps, play_verified, was_playing)
       VALUES (?, 'RUNNING', '20:00', 'Video', 'PLAYLISTFILE1', 'FAILOVERFILE1', 'r1', ?, 1, 1)`,
    )
      .bind(date, JSON.stringify(["init", "refresh-1", "refresh-2", "enable", "play", "disable-failover"]))
      .run();

    media.startPlaying();
    const meter = meterD1(env.DB);
    const start = zonedEpoch(date, "20:10", TZ);
    await driveDay({ ...bindings, DB: meter.db }, await readConfig(env.DB), date, start, clockAt(start));
    expect(meter.read).toBeLessThanOrEqual(BUDGET.liveTick.read);
    expect(meter.written).toBeLessThanOrEqual(BUDGET.liveTick.written);
  });

  it("a Today poll reads the screen's rows, not the history", async () => {
    const today = zonedParts(Date.now(), TZ).date;
    await seedHistory(today);

    // A completed stream day has already been decided, even when CI runs after decision time.
    await env.DB.prepare("INSERT INTO stream_events (date, status, run_id) VALUES (?, 'DONE', 'r1')").bind(today).run();

    await env.DB.prepare("INSERT INTO runs (id, date, state, created_at) VALUES ('r1', ?, 'DONE', ?)")
      .bind(today, new Date().toISOString())
      .run();

    for (let n = 0; n < EVENTS_PER_RUN; n++)
      await env.DB.prepare("INSERT INTO run_events (run_id, level, message) VALUES ('r1', 'info', ?)")
        .bind(`event ${n}`)
        .run();

    const meter = meterD1(env.DB);
    const metered = { ...bindings, DB: meter.db, DEV_DISABLE_ACCESS: "true" } as Bindings;
    const response = await app.request("/api/today", {}, metered);
    expect(response.status).toBe(200);
    expect(meter.written).toBe(0);
    expect(meter.read).toBeLessThanOrEqual(BUDGET.poll.read);

    // The next poll asks only for newer events.
    const { events } = await response.json<{ events: { id: number }[] }>();

    meter.reset();
    await app.request(`/api/today?run=r1&after=${events.at(-1)?.id}`, {}, metered);
    expect(meter.read).toBeLessThanOrEqual(BUDGET.incrementalPoll.read);
  });
});

const clockAt = (start: number): Clock => {
  let t = start;

  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
  };
};

function dayBefore(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}

/** Finished days, each with a run, its events and the day's purged stream keys. */
async function seedHistory(today: string) {
  const statements: D1PreparedStatement[] = [];

  for (let back = 1; back <= HISTORY_DAYS; back++) {
    const date = dayBefore(today, back);
    const id = `old-${back}`;
    const ended = `${date}T22:00:00.000Z`;

    statements.push(
      env.DB.prepare(
        "INSERT INTO runs (id, date, state, created_by, created_at, ended_at) VALUES (?, ?, 'DONE', 'automation', ?, ?)",
      ).bind(id, date, `${date}T18:00:00.000Z`, ended),
      env.DB.prepare("INSERT INTO stream_events (date, status, run_id, finished_at) VALUES (?, 'DONE', ?, ?)").bind(
        date,
        id,
        ended,
      ),
    );

    for (let n = 0; n < EVENTS_PER_RUN; n++)
      statements.push(
        env.DB.prepare("INSERT INTO run_events (run_id, level, message) VALUES (?, 'info', ?)").bind(id, `event ${n}`),
      );

    for (const network of ["alpha", "beta"])
      statements.push(
        env.DB.prepare(
          `INSERT INTO stream_keys (id, date, network, key_hmac, key_hint, account, status, source, updated_by)
           VALUES (?, ?, ?, ?, '…abcd', 'Account', 'purged', 'admin', 'test')`,
        ).bind(`${id}-${network}`, date, network, `${id}-${network}`),
      );
  }

  await env.DB.batch(statements);
}
