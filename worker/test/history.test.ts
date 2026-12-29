import { env } from "cloudflare:test";
import { expect, it } from "vitest";
import type { Bindings } from "../src/env";
import app from "../src/index";

it("compares whole months and returns every run and day for the selected month", async () => {
  const insertRun = env.DB.prepare(
    `INSERT INTO runs (id, date, state, server_id, hourly_price, created_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  const insertDay = env.DB.prepare("INSERT INTO stream_events (date, status) VALUES (?, ?)");

  await env.DB.batch([
    ...Array.from({ length: 22 }, (_, i) =>
      insertRun.bind(
        `dec-${i}`,
        "2026-12-31",
        i === 0 ? "FAILED" : "DONE",
        String(i),
        0.02,
        "2026-12-31T23:30:00.250Z",
        "2027-01-01T00:30:00.250Z",
      ),
    ),
    ...Array.from({ length: 15 }, (_, i) =>
      insertDay.bind(`2026-12-${String(i + 2).padStart(2, "0")}`, i < 3 ? "DONE" : "NO_STREAM"),
    ),
    insertRun.bind("no-server", "2026-12-01", "FAILED", null, null, "2026-12-01T12:00:00.000Z", null),
    insertRun.bind("unknown", "2026-12-02", "DONE", "24", null, "2026-12-02T12:00:00.000Z", "2026-12-02T13:00:00.000Z"),
    insertRun.bind("jan", "2027-01-01", "DONE", "25", 0.3, "2027-01-01T12:00:00.000Z", "2027-01-01T12:30:00.000Z"),
    insertDay.bind("2027-01-01", "DONE"),
  ]);

  const latest = await getHistory();
  expect(latest.status).toBe(200);

  const view = await latest.json<{
    month: string;
    months: { month: string; cost: number; broadcastDays: number; unpricedRuns: number }[];
    runs: { id: string }[];
  }>();

  expect(view.month).toBe("2027-01");
  expect(view.runs.map((run) => run.id)).toEqual(["jan"]);

  expect(view.months).toEqual([
    { month: "2027-01", cost: 0.15, broadcastDays: 1, unpricedRuns: 0 },
    { month: "2026-12", cost: expect.closeTo(0.44, 8), broadcastDays: 3, unpricedRuns: 1 },
  ]);

  const december = await (await getHistory("?month=2026-12")).json<{
    month: string;
    runs: unknown[];
    days: unknown[];
  }>();

  expect(december.month).toBe("2026-12");
  expect(december.runs).toHaveLength(24);
  expect(december.days).toHaveLength(15);
});

it("distinguishes days with no server costs from months with unknown server prices", async () => {
  const empty = await (await getHistory()).json();
  expect(empty).toMatchObject({ month: null, months: [], days: [], runs: [], keyCounts: [] });
  expect((await getHistory("?month=2026-13")).status).toBe(422);

  await env.DB.batch([
    env.DB.prepare("INSERT INTO stream_events (date, status) VALUES ('2026-10-01', 'NO_STREAM')"),
    env.DB.prepare("INSERT INTO runs (id, date, state, server_id) VALUES ('unknown', '2026-11-01', 'DONE', '123')"),
  ]);

  expect(await (await getHistory()).json()).toMatchObject({
    months: [
      { month: "2026-11", cost: null, broadcastDays: 0, unpricedRuns: 1 },
      { month: "2026-10", cost: 0, broadcastDays: 0, unpricedRuns: 0 },
    ],
  });
});

it("counts each day's keys per network in one read, whatever their status", async () => {
  const insertKey = env.DB.prepare(
    `INSERT INTO stream_keys (id, date, network, key_hmac, key_hint, account, source, status)
     VALUES (?, ?, ?, ?, 'abcd', 'Account', 'form', ?)`,
  );

  await env.DB.batch([
    env.DB.prepare("INSERT INTO stream_events (date, status) VALUES ('2026-12-20', 'DONE')"),
    insertKey.bind("a", "2026-12-20", "alpha", "h1", "purged"),
    insertKey.bind("b", "2026-12-20", "alpha", "h2", "active"),
    insertKey.bind("c", "2026-12-20", "beta", "h3", "disabled"),
    insertKey.bind("d", "2026-12-21", "custom", "h4", "active"),
    insertKey.bind("e", "2026-11-30", "alpha", "h5", "purged"),
  ]);

  const view = await (await getHistory("?month=2026-12")).json<{ keyCounts: unknown[] }>();

  expect(view.keyCounts).toEqual([
    { date: "2026-12-20", network: "alpha", count: 2 },
    { date: "2026-12-20", network: "beta", count: 1 },
    { date: "2026-12-21", network: "custom", count: 1 },
  ]);
});

const getHistory = (query = "") =>
  app.request(`/api/history${query}`, {}, { ...env, DEV_DISABLE_ACCESS: "true" } as Bindings);
