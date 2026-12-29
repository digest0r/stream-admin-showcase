import { env, fetchMock } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runTick } from "../src/events/engine";
import { sweepDue, sweepExpired } from "../src/runs";
import { bindings, DATE, fakeClock, hetzner, START, useAutomationFixture } from "./automation-fixture";
import { setSecret, setSetting } from "./settings-helper";

useAutomationFixture();

describe("hard stop", () => {
  it("deletes expired role=restream servers and ends their run, but leaves live ones", async () => {
    await setSecret("hetzner.api_token", "hetzner-token-1234");

    await env.DB.prepare("INSERT INTO runs (id, date, state, server_id) VALUES ('r1', ?, 'READY', '1')")
      .bind(DATE)
      .run();

    const now = Date.now();

    hetzner()
      .intercept({ path: /\/v1\/servers\?label_selector/ })
      .reply(200, {
        servers: [
          { id: 1, labels: { role: "restream", run: "r1", expires: String(Math.floor(now / 1000) - 60) } },
          { id: 2, labels: { role: "restream", run: "r2", expires: String(Math.floor(now / 1000) + 3600) } },
        ],
      });

    hetzner().intercept({ path: "/v1/servers/1", method: "DELETE" }).reply(200, {});
    hetzner().intercept({ path: "/v1/servers/1", method: "DELETE" }).reply(200, {});

    hetzner()
      .intercept({ path: "/v1/servers/1", method: "GET" })
      .reply(404, { error: { code: "not_found", message: "gone" } });

    expect(await sweepExpired(bindings, now, fakeClock(now).sleep)).toBe(1);

    expect(await env.DB.prepare("SELECT state, outcome FROM runs").first()).toMatchObject({
      state: "DONE",
      outcome: "expired (hard stop)",
    });
  });
});

describe("hard stop alerts", () => {
  const SLACK_PATH = "/services/T001/B001/test-webhook";
  const list = { path: /\/v1\/servers\?label_selector/ };
  const messages = async () => (await env.DB.prepare("SELECT message FROM alert_deliveries").all()).results;

  const slack = () =>
    fetchMock.get("https://hooks.slack.com").intercept({ path: SLACK_PATH, method: "POST" }).reply(200, "ok");

  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM alert_deliveries").run();
    await setSetting("stream.auto_mode", "false");
    await setSecret("hetzner.api_token", "hetzner-token-1234");
    await setSecret("alerts.slack_webhook", `https://hooks.slack.com${SLACK_PATH}`);
  });

  afterEach(() => {
    // The shared fixture also installs a persistent media server mock.
    expect(fetchMock.pendingInterceptors().filter((mock) => !mock.persist)).toEqual([]);
  });

  it("stays silent when an idle check recovers", async () => {
    hetzner().intercept(list).reply(503, {});
    hetzner().intercept(list).reply(200, { servers: [] });
    await runTick(bindings, fakeClock(START));
    expect(await messages()).toEqual([]);
  });

  it("reports a persistent check failure without exposing upstream text", async () => {
    hetzner()
      .intercept(list)
      .reply(503, { error: { message: "private" } })
      .times(2);

    slack();
    await runTick(bindings, fakeClock(START));
    expect(await messages()).toEqual([{ message: expect.stringMatching(/expired servers.*HTTP 503/) }]);
    expect(JSON.stringify(await messages())).not.toContain("private");
  });

  it("alerts on the first failed deletion and still deletes the next expired server", async () => {
    hetzner()
      .intercept(list)
      .reply(200, { servers: [123, 456].map((id) => ({ id, labels: { expires: "1" } })) });

    hetzner().intercept({ path: "/v1/servers/123", method: "DELETE" }).reply(403, {});
    hetzner().intercept({ path: "/v1/servers/456", method: "DELETE" }).reply(200, {});
    slack().times(2);
    await runTick(bindings, fakeClock(START));

    expect(await messages()).toEqual(
      expect.arrayContaining([
        { message: expect.stringMatching(/123.*HTTP 403/) },
        { message: expect.stringContaining("456") },
      ]),
    );
  });
});

describe("hard stop schedule", () => {
  const at = (minute: number) => Date.UTC(2026, 10, 20, 12, minute);

  const insertRun = (state: string, endedAt: string | null) =>
    env.DB.prepare("INSERT INTO runs (id, date, state, ended_at) VALUES ('r1', ?, ?, ?)")
      .bind(DATE, state, endedAt)
      .run();

  it("runs every tenth minute while no server can exist", async () => {
    expect(await sweepDue(env.DB, at(3))).toBe(false);
    expect(await sweepDue(env.DB, at(10))).toBe(true);
  });

  it("runs every minute while a run is not finished", async () => {
    await insertRun("TEARDOWN", null);
    expect(await sweepDue(env.DB, at(3))).toBe(true);
  });

  it("runs every minute for an hour after a run ended, then falls back", async () => {
    await insertRun("FAILED", new Date(at(3) - 30 * 60_000).toISOString());
    expect(await sweepDue(env.DB, at(3))).toBe(true);
    expect(await sweepDue(env.DB, at(3) + 2 * 3600_000)).toBe(false);
  });
});
