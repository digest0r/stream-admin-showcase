import { env, fetchMock } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { readConfig } from "../src/config";
import { describeToday, driveDay } from "../src/events/engine";
import app from "../src/index";
import { insertKey } from "../src/stream-keys/store";
import { bindings, DATE, fakeClock, hetzner, START, useAutomationFixture } from "./automation-fixture";
import { media } from "./media-server-fake";
import { setSecret, setSetting } from "./settings-helper";

useAutomationFixture();

const PLAY = "PUT /api/restreams/live/playback";

describe("the day", () => {
  async function plannedDay(over: Record<string, unknown> = {}) {
    await env.DB.prepare("INSERT INTO runs (id, date, state, server_id) VALUES ('r1', ?, 'READY', '4242')")
      .bind(DATE)
      .run();

    const columns = {
      date: DATE,
      status: "RUNNING",
      start_time: "20:00",
      video_name: "Video",
      playlist_file_id: "PLAYLISTFILE1",
      failover_file_id: "FAILOVERFILE1",
      run_id: "r1",
      ...over,
    };

    await env.DB.prepare(
      `INSERT INTO stream_events (${Object.keys(columns).join(",")}) VALUES (${Object.keys(columns)
        .map(() => "?")
        .join(",")})`,
    )
      .bind(...Object.values(columns))
      .run();
  }

  const doneBefore = JSON.stringify(["init", "refresh-1", "refresh-2"]);

  it("freezes the keys the restream took at refresh-2, not at earlier syncs", async () => {
    await plannedDay({ playlist_source: "database", done_steps: JSON.stringify(["init"]) });

    const key = await insertKey(
      bindings,
      { date: DATE, network: "alpha", key: "AL-1234567890abcdefgh", eventUrl: "", account: "Test" },
      { source: "admin" },
    );

    if (!key.ok) throw new Error(key.reason);

    const keyStatus = async () =>
      (await env.DB.prepare("SELECT status FROM stream_keys WHERE id = ?").bind(key.row.id).first())?.status;

    const clock = fakeClock(START - 300_000);
    await driveDay(bindings, await readConfig(env.DB), DATE, clock.now(), clock);
    expect(await keyStatus()).toBe("active");

    clock.t = START - 60_000;
    await driveDay(bindings, await readConfig(env.DB), DATE, clock.now(), clock);
    expect(await keyStatus()).toBe("used");
  });

  it("sets up the restream ten minutes before the start", async () => {
    media.reset();
    await plannedDay();
    const clock = fakeClock(START - 600_000);
    await driveDay(bindings, await readConfig(env.DB), DATE, clock.now(), clock);

    expect(media.restream).toMatchObject({
      failover: { fileId: "FAILOVERFILE1" },
      playlist: [{ fileId: "PLAYLISTFILE1" }],
    });

    expect(await env.DB.prepare("SELECT done_steps FROM stream_events").first()).toMatchObject({
      done_steps: '["init"]',
    });
  });

  it("enables outputs 15 s before the start and plays at +13 s, waiting inside the tick for the exact moment", async () => {
    await plannedDay({ done_steps: doneBefore });
    media.finishDownloads();
    media.addOutput("a", true);
    media.addOutput("b", false);

    const clock = fakeClock(START - 40_000);
    const config = await readConfig(env.DB);
    await driveDay(bindings, config, DATE, clock.now(), clock);
    expect(media.restream?.outputs.map((output) => output.enabled)).toEqual([true, true]);
    expect(media.calls).toContain(PLAY);
    expect(clock.t).toBeGreaterThanOrEqual(START + 13_000);

    expect(await env.DB.prepare("SELECT play_verified, was_playing FROM stream_events").first()).toMatchObject({
      play_verified: 1,
      was_playing: 1,
    });

    await env.DB.prepare(
      "INSERT INTO stream_keys (id, date, network, key_hmac, key_hint, account, status, source) VALUES ('submitted', ?, 'beta', 'one', '…', 'A', 'purged', 'admin')",
    )
      .bind(DATE)
      .run();

    const response = await app.request("/api/schedule?month=2026-11", {}, { ...bindings, DEV_DISABLE_ACCESS: "true" });
    const { days } = await response.json<{ days: { date: string; enabled: number; submitted: number }[] }>();

    // The enable step switched on both outputs, so both count as verified.
    expect(days.find((day) => day.date === DATE)).toMatchObject({ enabled: 2, submitted: 1 });

    const liveTick = fakeClock(START + 60_000);
    await driveDay(bindings, config, DATE, liveTick.now(), liveTick);
    const plan = await describeToday(bindings, liveTick.now(), config.schedule);

    expect(plan.steps.find((step) => step.id === "play")).toEqual({
      id: "play",
      at: new Date(START + 13_000).toISOString(),
      attempt: 1,
      done: true,
    });

    expect(media.restream?.failover?.enabled).toBe(false);
    expect(plan.steps.find((step) => step.id === "disable-failover")?.done).toBe(true);
    expect(media.calls.filter((call) => call === PLAY)).toHaveLength(1);
  });

  it("keeps failover enabled for an unverified attempt, then disables it when the retry is verified", async () => {
    await plannedDay({ done_steps: JSON.stringify(["init", "refresh-1", "refresh-2", "enable"]) });
    const config = await readConfig(env.DB);
    const clock = fakeClock(START);

    const playStep = async () =>
      (await describeToday(bindings, clock.now(), config.schedule)).steps.find((step) => step.id === "play");

    await driveDay(bindings, config, DATE, clock.now(), clock);
    expect(media.restream?.failover?.enabled).toBe(true);
    expect(await playStep()).toMatchObject({ at: new Date(START + 38_000).toISOString(), attempt: 2, done: false });

    media.finishDownloads();
    await driveDay(bindings, config, DATE, clock.now(), clock);
    expect(media.restream?.failover?.enabled).toBe(false);
    expect(await playStep()).toMatchObject({ at: new Date(START + 38_000).toISOString(), attempt: 2, done: true });
  });

  it("retries play when the file does not start, and gives up after the last attempt", async () => {
    await plannedDay({ done_steps: JSON.stringify(["init", "refresh-1", "refresh-2", "enable"]), play_attempts: 7 });
    const clock = fakeClock(START + 13_000 + 7 * 25_000);
    await driveDay(bindings, await readConfig(env.DB), DATE, clock.now(), clock);

    expect(await env.DB.prepare("SELECT status, play_attempts FROM stream_events").first()).toMatchObject({
      status: "FAILED",
      play_attempts: 8,
    });
  });

  it("detects the end of the video, then runs the shutdown sequence, purges the keys and deletes the server", async () => {
    await plannedDay({
      done_steps: JSON.stringify(["init", "refresh-1", "refresh-2", "enable", "play", "disable-failover"]),
      play_verified: 1,
      was_playing: 1,
    });

    await insertKey(
      bindings,
      { date: DATE, network: "alpha", key: "AL-1234567890abcdefgh", eventUrl: "", account: "Test" },
      { source: "admin" },
    );

    await setSecret("hetzner.api_token", "hetzner-token-1234");
    hetzner().intercept({ path: "/v1/servers/4242", method: "DELETE" }).reply(200, {});

    hetzner()
      .intercept({ path: "/v1/servers/4242", method: "GET" })
      .reply(404, { error: { code: "not_found", message: "gone" } });

    const clock = fakeClock(START + 3_600_000);
    await driveDay(bindings, await readConfig(env.DB), DATE, clock.now(), clock);
    expect(media.calls).toContain("PUT /api/restreams/live/outputs");
    expect(media.restream).toBeUndefined();
    expect(await env.DB.prepare("SELECT status FROM stream_events").first()).toMatchObject({ status: "DONE" });
    expect(await env.DB.prepare("SELECT state FROM runs").first()).toMatchObject({ state: "DONE" });

    expect(await env.DB.prepare("SELECT status, key_ciphertext FROM stream_keys").first()).toEqual({
      status: "purged",
      key_ciphertext: null,
    });
  });

  it("watches the live video for the whole tick with one restream, opened once", async () => {
    await plannedDay({
      done_steps: JSON.stringify(["init", "refresh-1", "refresh-2", "enable", "play", "disable-failover"]),
      play_verified: 1,
      was_playing: 1,
    });

    media.startPlaying();
    const clock = fakeClock(START + 600_000);
    const sleep = clock.sleep;

    // After the first pass the password is gone: a pass that re-opened the restream would stop asking the server.
    clock.sleep = async (ms) => {
      await env.DB.prepare("DELETE FROM secrets WHERE name = 'media.password'").run();
      await sleep(ms);
    };

    await driveDay(bindings, await readConfig(env.DB), DATE, clock.now(), clock);
    const watches = media.calls.filter((call) => call === "GET /api/restreams/live").length;
    expect(watches).toBeGreaterThanOrEqual(5);
    expect(media.calls.length).toBeLessThanOrEqual(7); // one request per 10 s check
  });

  describe("missed playback checks", () => {
    const TELEGRAM_TOKEN = "123456789:abcdefghijklmnopqrstuvwxyz";

    async function liveDay() {
      await env.DB.prepare("DELETE FROM alert_deliveries").run();
      await setSecret("alerts.telegram_token", TELEGRAM_TOKEN);
      await setSetting("alerts.telegram_chat_id", "-100123456789");

      await plannedDay({
        done_steps: JSON.stringify(["init", "refresh-1", "refresh-2", "enable", "play", "disable-failover"]),
        play_verified: 1,
        was_playing: 1,
      });

      media.startPlaying();
    }

    const expectAlert = () =>
      fetchMock
        .get("https://api.telegram.org")
        .intercept({ path: `/bot${TELEGRAM_TOKEN}/sendMessage`, method: "POST" })
        .reply(200, { ok: true, result: { message_id: 1 } });

    const tick = async (minute: number, misses: number) => {
      media.failNext = misses;
      const clock = fakeClock(START + minute * 60_000);
      await driveDay(bindings, await readConfig(env.DB), DATE, clock.now(), clock);
    };

    const codes = async () => {
      const { results } = await env.DB.prepare("SELECT notice FROM run_events ORDER BY id").all<{ notice: string }>();
      return results.map((row) => JSON.parse(row.notice).code);
    };

    const alerts = () => env.DB.prepare("SELECT COUNT(*) FROM alert_deliveries").first("COUNT(*)");

    it("logs a short blip once, names the request, and sends no alert", async () => {
      await liveDay();
      await tick(10, 2);
      await tick(11, 1);

      expect(await codes()).toEqual(["auto.watch_missed", "auto.watch_missed"]);

      expect(await env.DB.prepare("SELECT notice FROM run_events").first("notice")).toMatch(
        /check playback: Media server HTTP 503 \(\d+ ms\)/,
      );

      expect(await alerts()).toBe(0);

      expect(await env.DB.prepare("SELECT watch_misses, status, finished_at FROM stream_events").first()).toEqual({
        watch_misses: 0,
        status: "RUNNING",
        finished_at: null,
      });
    });

    it("alerts once per lasting outage, across ticks, and again for the next outage", async () => {
      await liveDay();
      expectAlert();
      await tick(10, 100);
      await tick(11, 2);
      expect(await codes()).toEqual(["auto.watch_missed", "auto.watch_failing", "auto.watch_recovered"]);
      expect(await alerts()).toBe(1);

      expectAlert();
      await tick(12, 3);
      expect(await alerts()).toBe(2);
    });
  });

  it("does not run twice when another tick holds the lock", async () => {
    await plannedDay({ lock_until: START + 999_999_999 });
    media.finishDownloads();
    await driveDay(bindings, await readConfig(env.DB), DATE, START, fakeClock(START));
    expect(media.calls).toEqual([]);
  });

  it("fails the day, not silently, when the server run has ended", async () => {
    await plannedDay();
    await env.DB.prepare("UPDATE runs SET state = 'DONE', outcome = 'expired (hard stop)'").run();
    await driveDay(bindings, await readConfig(env.DB), DATE, START, fakeClock(START));

    expect(await env.DB.prepare("SELECT status, reason FROM stream_events").first()).toMatchObject({
      status: "FAILED",
    });
  });
});
