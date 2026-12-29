import { env, fetchMock } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { reportAlert, reportDayFailure, retractIncident, retryAlerts } from "../src/alerts";
import { NOTIFIERS } from "../src/alerts/notifiers";
import { readConfig, writeSecret, writeSetting } from "../src/config";
import { decide } from "../src/events/engine";
import app from "../src/index";
import { notice } from "../src/notices";

const bindings = { ...env, DEV_DISABLE_ACCESS: "true" };
const TELEGRAM = "https://api.telegram.org";
const SLACK = "https://hooks.slack.com";
const TOKEN = "123456789:abcdefghijklmnopqrstuvwxyz";
const TELEGRAM_PATH = `/bot${TOKEN}/sendMessage`;
const SLACK_PATH = "/services/T001/B001/test-webhook";
const DATE = "2026-11-20";

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

beforeEach(async () => {
  for (const table of ["alert_deliveries", "secrets", "settings", "profile_settings", "stream_events"])
    await env.DB.prepare(`DELETE FROM ${table}`).run();
});

afterEach(() => {
  fetchMock.assertNoPendingInterceptors();
});

it("sends a schedule incident to every configured provider once and retries only failed deliveries", async () => {
  expect(await writeSecret(bindings, "alerts.telegram_token", TOKEN, "test")).toEqual({});
  expect(await writeSetting(env.DB, "alerts.telegram_chat_id", "-100123456789")).toBeNull();
  expect(await writeSecret(bindings, "alerts.slack_webhook", SLACK + SLACK_PATH, "test")).toEqual({});
  const text = `Stream Admin · ${DATE}\nThe playlist sheet ID and tab name are not set`;

  fetchMock
    .get(TELEGRAM)
    .intercept({
      path: TELEGRAM_PATH,
      method: "POST",
      body: JSON.stringify({ chat_id: "-100123456789", text }),
    })
    .reply(200, { ok: true });

  fetchMock.get(SLACK).intercept({ path: SLACK_PATH, method: "POST" }).reply(503, "try again");

  expect(await writeSetting(env.DB, "stream.playlist_source", "sheet")).toBeNull();
  const config = await readConfig(env.DB);
  const runDecision = () => decide(bindings, config, DATE, Date.now(), { early: true });
  await Promise.all([runDecision(), runDecision()]);
  await runDecision();
  const rows = () => env.DB.prepare("SELECT provider, attempts, next_at FROM alert_deliveries ORDER BY provider").all();

  expect((await rows()).results).toEqual([
    { provider: "slack", attempts: 1, next_at: expect.any(Number) },
    { provider: "telegram", attempts: 1, next_at: null },
  ]);

  await env.DB.prepare("UPDATE alert_deliveries SET next_at = 0 WHERE provider = 'slack'").run();

  fetchMock
    .get(SLACK)
    .intercept({ path: SLACK_PATH, method: "POST", body: JSON.stringify({ text }) })
    .reply(200, "ok");

  await Promise.all([retryAlerts(bindings), retryAlerts(bindings)]);
  expect((await rows()).results[0]).toEqual({ provider: "slack", attempts: 2, next_at: null });
});

it("tests a saved destination without exposing its credentials or queueing a test incident", async () => {
  const save = (value: string) =>
    app.request(
      "/api/secrets/alerts.telegram_token",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value }),
      },
      bindings,
    );

  const send = () => app.request("/api/settings/alerts/telegram/test", { method: "POST" }, bindings);
  expect((await send()).status).toBe(422);
  expect((await save("not-a-bot-token")).status).toBe(422);
  expect((await save(TOKEN)).status).toBe(204);
  expect((await send()).status).toBe(422);
  expect(await writeSetting(env.DB, "alerts.telegram_chat_id", "-100123456789")).toBeNull();

  fetchMock.get(TELEGRAM).intercept({ path: TELEGRAM_PATH, method: "POST" }).reply(401, TOKEN);

  const rejected = await send();
  expect(rejected.status).toBe(502);
  expect(await rejected.text()).not.toContain(TOKEN);

  fetchMock
    .get(TELEGRAM)
    .intercept({
      path: TELEGRAM_PATH,
      method: "POST",
      body: JSON.stringify({
        chat_id: "-100123456789",
        text: "Stream Admin: test alert. This destination can receive alerts.",
      }),
    })
    .reply(200, { ok: true, result: { message_id: 1 } });

  expect((await send()).status).toBe(204);
  expect(await env.DB.prepare("SELECT count(*) AS count FROM alert_deliveries").first("count")).toBe(0);
});

it("words a failed day by the reason's own text when one exists, otherwise as a failed automatic stream", async () => {
  expect(await writeSecret(bindings, "alerts.slack_webhook", SLACK + SLACK_PATH, "test")).toEqual({});
  fetchMock.get(SLACK).intercept({ path: SLACK_PATH, method: "POST" }).reply(200, "ok").times(2);
  await reportDayFailure(bindings, "own-text", notice("day.play_gave_up", { max: 8 }), DATE);
  await reportDayFailure(bindings, "generic", notice("day.run_ended", { outcome: "missing" }), DATE);

  const message = (incident: string) =>
    env.DB.prepare("SELECT message FROM alert_deliveries WHERE incident = ?").bind(incident).first("message");

  expect(await message("own-text")).toContain("after 8 attempts");
  expect(await message("generic")).toContain("The automatic stream day failed (day.run_ended)");
});

it("refuses to delete a Telegram message without its original chat", async () => {
  const target = JSON.stringify({ token: TOKEN, chatId: "-100123456789" });
  expect(await NOTIFIERS.telegram.retract?.(target, "42")).toBe("rejected");
});

it("retracts an incident: deletes sent messages, counts gone ones as deleted, retries and stops unsent ones", async () => {
  expect(await writeSecret(bindings, "alerts.telegram_token", TOKEN, "test")).toEqual({});
  expect(await writeSetting(env.DB, "alerts.telegram_chat_id", "-100123456789")).toBeNull();
  expect(await writeSecret(bindings, "alerts.slack_webhook", SLACK + SLACK_PATH, "test")).toEqual({});

  fetchMock
    .get(TELEGRAM)
    .intercept({ path: TELEGRAM_PATH, method: "POST" })
    .reply(200, { ok: true, result: { message_id: 42 } });

  fetchMock.get(SLACK).intercept({ path: SLACK_PATH, method: "POST" }).reply(503, "try again");
  await reportAlert(bindings, "info", notice("alert.test"), DATE);

  const rows = () =>
    env.DB.prepare(
      "SELECT provider, next_at, message_id, retract_next_at, retract_attempts FROM alert_deliveries ORDER BY provider",
    ).all();

  expect((await rows()).results).toEqual([
    { provider: "slack", next_at: expect.any(Number), message_id: null, retract_next_at: null, retract_attempts: 0 },
    { provider: "telegram", next_at: null, message_id: "-100123456789:42", retract_next_at: null, retract_attempts: 0 },
  ]);

  // Message 42 in a newly configured chat may belong to somebody else.
  expect(await writeSetting(env.DB, "alerts.telegram_chat_id", "-100987654321")).toBeNull();

  const deleteTelegram = () =>
    fetchMock.get(TELEGRAM).intercept({
      path: `/bot${TOKEN}/deleteMessage`,
      method: "POST",
      body: JSON.stringify({ chat_id: "-100123456789", message_id: 42 }),
    });

  deleteTelegram().reply(503, "busy");

  await retractIncident(bindings, "info");

  expect((await rows()).results).toEqual([
    { provider: "slack", next_at: null, message_id: null, retract_next_at: null, retract_attempts: 0 },
    {
      provider: "telegram",
      next_at: null,
      message_id: "-100123456789:42",
      retract_next_at: expect.any(Number),
      retract_attempts: 1,
    },
  ]);

  await env.DB.prepare("UPDATE alert_deliveries SET retract_next_at = 0 WHERE provider = 'telegram'").run();
  deleteTelegram().reply(400, { ok: false, description: "Bad Request: message to delete not found" });
  await retryAlerts(bindings);

  expect((await rows()).results[1]).toEqual({
    provider: "telegram",
    next_at: null,
    message_id: null,
    retract_next_at: null,
    retract_attempts: 2,
  });
});
