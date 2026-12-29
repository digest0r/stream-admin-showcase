import { env, fetchMock } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { readConfig } from "../src/config";
import type { Bindings } from "../src/env";
import { zonedEpoch, zonedParts } from "../src/events/day";
import { decide, describeToday, readDecision } from "../src/events/engine";
import app from "../src/index";
import { bindings, DATE, hetzner, START, TZ, testServiceAccount, useAutomationFixture } from "./automation-fixture";
import { setSecret, setSetting } from "./settings-helper";

useAutomationFixture();

describe("decision", () => {
  async function sheetSetup(rows: string[][]) {
    await setSecret("google.service_account", await testServiceAccount());
    await setSetting("stream.playlist_source", "sheet");
    await setSetting("google.playlist_sheet_id", "sheet123456789");
    await setSetting("google.playlist_sheet_name", "Playlist");

    fetchMock
      .get("https://oauth2.googleapis.com")
      .intercept({ path: "/token", method: "POST" })
      .reply(200, { access_token: "tok", expires_in: 3600 });

    fetchMock
      .get("https://sheets.googleapis.com")
      .intercept({ path: /\/v4\/spreadsheets\/sheet123456789\/values\// })
      .reply(200, { values: rows });
  }

  const streamRow = [
    "2026-11-20",
    "Video",
    "https://drive.google.com/file/d/PLAYLISTFILE1/view",
    "https://drive.google.com/file/d/FAILOVERFILE1/view",
  ];

  const rowWithoutFailover = streamRow.slice(0, 3);

  it("does nothing before the decision time", async () => {
    await decide(bindings, await readConfig(env.DB), DATE, zonedEpoch(DATE, "17:29", TZ));
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM stream_events").first()).toEqual({ n: 0 });
  });

  it("checks a fresh playlist at any time without recording a decision or starting a run", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(zonedEpoch(DATE, "17:15", TZ));

    const check = () =>
      app.request("/api/automation/check-today", { method: "POST" }, { ...bindings, DEV_DISABLE_ACCESS: "true" });

    const nextSheetResponse = () =>
      fetchMock
        .get("https://sheets.googleapis.com")
        .intercept({ path: /\/v4\/spreadsheets\/sheet123456789\/values\// });

    try {
      await setSetting("stream.auto_mode", "false");
      await setSetting("stream.playlist_source", "sheet");
      const missing = await check();
      expect(missing.status).toBe(409);
      expect(await missing.json()).toMatchObject({ notice: { code: "http.no_sheet" } });

      await sheetSetup([["2026-11-20 19:45", ...streamRow.slice(1)]]);
      const found = await check();
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual({ status: "PLANNED", startTime: "19:45", videoName: "Video" });
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM stream_events").first()).toEqual({ n: 0 });

      await setSetting("stream.auto_mode", "true");
      await setSetting("stream.decision_time", "17:30");
      now.mockReturnValue(zonedEpoch(DATE, "18:00", TZ));
      nextSheetResponse().reply(200, { values: [streamRow] });
      expect(await (await check()).json()).toMatchObject({ status: "PLANNED" });
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM stream_events").first()).toEqual({ n: 0 });
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM runs").first()).toEqual({ n: 0 });

      await env.DB.prepare("INSERT INTO stream_events (date, status) VALUES (?, 'SKIPPED')").bind(DATE).run();
      nextSheetResponse().reply(200, { values: [] });
      const empty = await check();
      expect(empty.status).toBe(200);
      expect(await empty.json()).toMatchObject({ status: "NO_STREAM", reason: { code: "day.no_row" } });

      nextSheetResponse().reply(200, { values: [rowWithoutFailover] });
      const invalid = await check();
      expect(invalid.status).toBe(200);
      expect(await invalid.json()).toMatchObject({ status: "FAILED", reason: { code: "day.no_failover" } });

      nextSheetResponse().reply(403);
      const denied = await check();
      expect(denied.status).toBe(502);
      expect(await denied.json()).toMatchObject({ notice: { code: "http.playlist_check_failed" } });
      expect(await env.DB.prepare("SELECT status FROM stream_events").first()).toEqual({ status: "SKIPPED" });
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM runs").first()).toEqual({ n: 0 });
    } finally {
      now.mockRestore();
    }
  });

  it("records a no-stream day without touching Hetzner", async () => {
    await sheetSetup([["2026-11-19", ...streamRow.slice(1)]]);
    await decide(bindings, await readConfig(env.DB), DATE, zonedEpoch(DATE, "17:31", TZ));

    expect(await env.DB.prepare("SELECT status, reason FROM stream_events").first()).toMatchObject({
      status: "NO_STREAM",
    });
  });

  it("uses the built-in schedule for decisions, even when the Sheet is configured", async () => {
    await setSetting("stream.playlist_source", "database");
    await setSetting("stream.start_time", "19:45");
    await setSetting("google.playlist_sheet_id", "sheet123456789");
    await setSetting("google.playlist_sheet_name", "Playlist");
    const config = await readConfig(env.DB);
    const at = zonedEpoch(DATE, "17:31", TZ);
    const read = () => readDecision(bindings, config, DATE, at);
    expect(await read()).toMatchObject({ status: "NO_STREAM", reason: { code: "day.no_scheduled_video" } });

    await env.DB.prepare(
      "INSERT INTO videos (id, name, duration_seconds, video_link, failover_link) VALUES ('draft', 'Draft', 500, 'PLAYLISTFILE1', 'FAILOVERFILE1')",
    ).run();

    await env.DB.prepare("INSERT INTO schedule_entries (date, video_id) VALUES (?, 'draft')").bind(DATE).run();

    expect(await read()).toEqual({
      status: "PLANNED",
      videoName: "Draft",
      startTime: "19:45",
      playlistFileId: "PLAYLISTFILE1",
      failoverFileId: "FAILOVERFILE1",
    });

    await decide(bindings, config, DATE, at);

    expect(await env.DB.prepare("SELECT status, playlist_source FROM stream_events").first()).toEqual({
      status: "PLANNED",
      playlist_source: "database",
    });
  });

  it("keeps the rundown the event was decided with when the setting changes later", async () => {
    await setSetting("stream.playlist_source", "database");

    await env.DB.prepare(
      "INSERT INTO videos (id, name, duration_seconds, video_link, failover_link) VALUES ('v', 'V', 500, 'PLAYLISTFILE1', 'FAILOVERFILE1')",
    ).run();

    await env.DB.prepare("INSERT INTO schedule_entries (date, video_id) VALUES (?, 'v')").bind(DATE).run();
    const at = zonedEpoch(DATE, "17:31", TZ);
    await decide(bindings, await readConfig(env.DB), DATE, at);

    const initAt = async () =>
      (await describeToday(bindings, at, (await readConfig(env.DB)).schedule)).steps.find((step) => step.id === "init")
        ?.at;

    const decided = await initAt();
    expect(decided).toBe(new Date(START - 600_000).toISOString());

    await setSetting("stream.rundown", {
      init: -1200,
      "refresh-1": -300,
      "refresh-2": -60,
      enable: -15,
      play: 13,
      "disable-failover": 20,
    });

    expect(await initAt()).toBe(decided);
  });

  it("fails the day when the failover link is empty", async () => {
    await sheetSetup([rowWithoutFailover]);
    await decide(bindings, await readConfig(env.DB), DATE, zonedEpoch(DATE, "17:31", TZ));

    const day = await env.DB.prepare("SELECT status, reason FROM stream_events").first<{
      status: string;
      reason: string;
    }>();

    expect(day?.status).toBe("FAILED");
    expect(day?.reason).toContain("failover link");
  });

  it("lets a Today poll past the decision time decide instead of waiting for the cron tick", async () => {
    await setSetting("stream.decision_time", "00:00");
    await sheetSetup([["2020-01-01", ...streamRow.slice(1)]]);
    const response = await app.request("/api/today", {}, { ...bindings, DEV_DISABLE_ACCESS: "true" } as Bindings);
    const body = (await response.json()) as { today: { date: string }; days: { date: string; status: string }[] };
    expect(body.today.date).toBe(zonedParts(Date.now(), TZ).date);
    expect(body.days).toEqual([expect.objectContaining({ date: body.today.date, status: "NO_STREAM" })]);
  });

  it("decides before the decision time only when asked to decide early", async () => {
    await sheetSetup([rowWithoutFailover]);
    const before = zonedEpoch(DATE, "12:00", TZ);
    await decide(bindings, await readConfig(env.DB), DATE, before);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM stream_events").first()).toEqual({ n: 0 });
    await decide(bindings, await readConfig(env.DB), DATE, before, { early: true });
    expect(await env.DB.prepare("SELECT status FROM stream_events").first()).toMatchObject({ status: "FAILED" });
  });

  it("records the configured start time, not only 18:00 or 20:00", async () => {
    await setSetting("stream.decision_time", "15:20");
    await setSetting("stream.start_time", "15:30");
    await sheetSetup([rowWithoutFailover]);
    await decide(bindings, await readConfig(env.DB), DATE, zonedEpoch(DATE, "15:20", TZ));

    expect(await env.DB.prepare("SELECT status, start_time FROM stream_events").first()).toMatchObject({
      status: "FAILED",
      start_time: "15:30",
    });
  });

  it("plans a stream day and starts the server; a failed creation is retried on the next tick", async () => {
    await setSecret("hetzner.api_token", "hetzner-token-1234");
    await setSecret("cloudflare.tunnel_token", "tunnel-token-abcd1234");
    await setSetting("hetzner.locations", ["fsn1"]);
    await sheetSetup([streamRow]);

    const catalog = {
      server_types: [
        {
          name: "cpx22",
          description: "",
          cores: 2,
          memory: 4,
          disk: 80,
          architecture: "x86",
          prices: [{ location: "fsn1", price_hourly: { gross: "0.01" } }],
        },
      ],
    };

    hetzner().intercept({ path: "/v1/server_types?per_page=50" }).reply(200, catalog).times(2);

    hetzner()
      .intercept({ path: "/v1/firewalls?name=stream-admin-restream" })
      .reply(200, { firewalls: [{ id: 77 }] })
      .times(2);

    hetzner()
      .intercept({ path: "/v1/servers", method: "POST" })
      .reply(412, { error: { code: "resource_unavailable", message: "no capacity" } });

    hetzner()
      .intercept({ path: "/v1/servers", method: "POST" })
      .reply(201, { server: { id: 4242, public_net: { ipv4: { ip: "203.0.113.9" } } } });

    const at = zonedEpoch(DATE, "17:31", TZ);
    await decide(bindings, await readConfig(env.DB), DATE, at);

    expect(
      await env.DB.prepare(
        "SELECT status, run_id, start_time, playlist_file_id, failover_file_id FROM stream_events",
      ).first(),
    ).toMatchObject({
      status: "PLANNED",
      run_id: null,
      start_time: "20:00",
      playlist_file_id: "PLAYLISTFILE1",
      failover_file_id: "FAILOVERFILE1",
    });

    await decide(bindings, await readConfig(env.DB), DATE, at + 60_000);
    const day = await env.DB.prepare("SELECT run_id FROM stream_events").first<{ run_id: string }>();
    expect(day?.run_id).toBeTruthy();

    expect(await env.DB.prepare("SELECT server_id, state FROM runs WHERE state != 'FAILED'").first()).toMatchObject({
      server_id: "4242",
      state: "PROVISIONING",
    });
  });
});

describe("server creation retries", () => {
  async function plannedWithoutRun() {
    await env.DB.prepare(
      "INSERT INTO stream_events (date, status, start_time, video_name, playlist_file_id, failover_file_id) VALUES (?, 'PLANNED', '20:00', 'Video', 'PLAYLISTFILE1', 'FAILOVERFILE1')",
    )
      .bind(DATE)
      .run();
  }

  it("fails the day after the last allowed attempt instead of creating runs every minute", async () => {
    await plannedWithoutRun();

    for (const id of ["f1", "f2", "f3"])
      await env.DB.prepare("INSERT INTO runs (id, date, state, created_by) VALUES (?, ?, 'FAILED', 'automation')")
        .bind(id, DATE)
        .run();

    await decide(bindings, await readConfig(env.DB), DATE, zonedEpoch(DATE, "17:40", TZ));

    const day = await env.DB.prepare("SELECT status, reason FROM stream_events").first<{
      status: string;
      reason: string;
    }>();

    expect(day?.status).toBe("FAILED");
    expect(day?.reason).toContain("3 attempts");
  });

  it("leaves the server to whoever holds the day's lock", async () => {
    await plannedWithoutRun();
    const at = zonedEpoch(DATE, "17:40", TZ);

    await env.DB.prepare("UPDATE stream_events SET lock_until = ?")
      .bind(at + 60_000)
      .run();

    await decide(bindings, await readConfig(env.DB), DATE, at);

    expect(await env.DB.prepare("SELECT status, reason FROM stream_events").first()).toEqual({
      status: "PLANNED",
      reason: null,
    });
  });

  it("does not count runs from before the day was started over", async () => {
    await plannedWithoutRun();

    for (const id of ["f1", "f2", "f3"])
      await env.DB.prepare(
        "INSERT INTO runs (id, date, state, created_by, created_at) VALUES (?, ?, 'FAILED', 'automation', '2000-01-01T00:00:00.000Z')",
      )
        .bind(id, DATE)
        .run();

    await decide(bindings, await readConfig(env.DB), DATE, zonedEpoch(DATE, "17:40", TZ));
    expect(await env.DB.prepare("SELECT status FROM stream_events").first()).toMatchObject({ status: "PLANNED" });
  });

  it("stops retrying at the start time", async () => {
    await plannedWithoutRun();
    await decide(bindings, await readConfig(env.DB), DATE, START);
    expect(await env.DB.prepare("SELECT status FROM stream_events").first()).toMatchObject({ status: "FAILED" });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM runs").first()).toEqual({ n: 0 });
  });
});
