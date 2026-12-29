import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Bindings } from "../src/env";
import app from "../src/index";
import { signIntake } from "../src/stream-keys/hmac";
import { todayIso } from "../src/stream-keys/rules/date";
import { decryptKey } from "../src/stream-keys/secret";
import { SETTINGS_TABLES, setSetting } from "./settings-helper";

const INTAKE_HOST = "intake.example.com";
const SECRET = "intake-secret-for-tests";
const KEY = "AL-1234567890123456-0-AbCdEf_gh-12";

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM stream_keys").run();
  await env.DB.prepare("DELETE FROM intake_nonces").run();
  for (const table of SETTINGS_TABLES) await env.DB.prepare(`DELETE FROM ${table}`).run();
});

describe("intake signature", () => {
  it("matches the reference vector a sender in another repository can assert too", async () => {
    expect(await signIntake("intake-secret-for-tests", "1800000000", "nonce-12345678", '{"a":1}')).toBe(
      "0dfcd5e05c6710a0a3ff2068343e9e440f0ba6a2015eaba6a8146da0acc3b3cf",
    );
  });
});

describe("intake endpoint", () => {
  it("stores an encrypted key and returns id and hint", async () => {
    const res = await intake(payload());
    expect(res.status).toBe(201);
    const body = await res.json<{ id: string; keyHint: string }>();
    expect(body.keyHint).toBe("…h-12");

    const row = await env.DB.prepare("SELECT * FROM stream_keys WHERE id = ?")
      .bind(body.id)
      .first<Record<string, string>>();

    expect(row?.key_ciphertext).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain(KEY);
    expect(row?.source).toBe("form");
    expect(await decryptKey(bindings(), body.id)).toBe(KEY);
  });

  it("is idempotent on submissionId", async () => {
    const data = payload();
    const first = await intake(data);
    const second = await intake(data);
    expect(second.status).toBe(200);
    expect((await second.json<{ id: string }>()).id).toBe((await first.json<{ id: string }>()).id);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM stream_keys").first<{ n: number }>())?.n).toBe(1);
  });

  it("rejects the same key for the same day as a duplicate", async () => {
    const date = tomorrow();
    expect((await intake(payload({ date }))).status).toBe(201);
    expect((await intake(payload({ date }))).status).toBe(409);
    expect((await intake(payload({ date, network: "beta", key: "a1b2-c3d4-e5f6" }))).status).toBe(201);
  });

  it("returns field errors with the shared error codes", async () => {
    const res = await intake(payload({ key: "nope" }));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "invalid", fieldErrors: { key: "key_alpha_format" } });
  });

  it("checks the date against today in the configured time zone, not a fixed one", async () => {
    // Kiritimati (UTC+14) is always at least a day ahead of Pago Pago (UTC-11), whatever the time of day.
    await setSetting("stream.timezone", "Pacific/Kiritimati");

    const res = await intake(payload({ date: todayIso(new Date(), "Pacific/Pago_Pago") }));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ fieldErrors: { date: "date_in_past" } });
  });

  it("requires a submissionId", async () => {
    const { submissionId: _omit, ...rest } = payload();
    expect((await intake(rest)).status).toBe(422);
  });

  it("rejects a bad signature, a wrong secret and a missing signature", async () => {
    expect((await intake(payload(), { signature: "00".repeat(32) })).status).toBe(401);
    expect((await intake(payload(), { secret: "another-secret" })).status).toBe(401);
    expect((await intake(payload(), { signature: "" })).status).toBe(401);
  });

  it("rejects a body that differs from the signed one", async () => {
    const body = JSON.stringify(payload());
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await signIntake(SECRET, timestamp, "nonce-12345678", body);

    const res = await intake(null, {
      raw: body.replace("Test Account", "Other"),
      timestamp: Number(timestamp),
      nonce: "nonce-12345678",
      signature,
    });

    expect(res.status).toBe(401);
  });

  it("rejects timestamps outside the 5 minute window", async () => {
    const now = Math.floor(Date.now() / 1000);
    expect((await intake(payload(), { timestamp: now - 400 })).status).toBe(401);
    expect((await intake(payload(), { timestamp: now + 400 })).status).toBe(401);
  });

  it("rejects a replayed nonce", async () => {
    const nonce = "replayed-nonce-1";
    expect((await intake(payload(), { nonce })).status).toBe(201);
    expect((await intake(payload(), { nonce })).status).toBe(401);
  });

  it("rejects bodies over 16 KB", async () => {
    expect((await intake(payload({ account: "a".repeat(17_000) }))).status).toBe(413);
  });

  it("answers 503 when INTAKE_SECRET is not configured", async () => {
    expect((await intake(payload(), { env: { INTAKE_SECRET: undefined } })).status).toBe(503);
  });

  it("serves only the intake route on the intake host and nothing of /v1 elsewhere", async () => {
    expect((await app.request(`https://${INTAKE_HOST}/api/stream-keys`, {}, bindings())).status).toBe(404);
    expect((await app.request(`https://${INTAKE_HOST}/`, {}, bindings())).status).toBe(404);
    expect((await app.request(`https://${INTAKE_HOST}/v1/other`, {}, bindings())).status).toBe(404);
    expect((await intake(payload(), { host: "admin.example.com" })).status).toBe(404);
    expect((await intake(payload(), { env: { INTAKE_HOSTNAME: undefined } })).status).toBe(404);
  });
});

describe("admin keys API", () => {
  const admin = (path: string, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { "Content-Type": "application/json", ...init.headers } }, bindings());

  const send = (method: string, path: string, body?: unknown) =>
    admin(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

  const entry = (overrides: Record<string, unknown> = {}) => ({
    date: "2026-12-24",
    network: "alpha",
    key: KEY,
    eventUrl: "",
    account: "Admin Account",
    ...overrides,
  });

  it("requires Access", async () => {
    const res = await app.request(
      "/api/stream-keys",
      {},
      bindings({
        DEV_DISABLE_ACCESS: undefined,
        ACCESS_AUDIENCE: "aud",
        ACCESS_TEAM_DOMAIN: "https://team.example.com",
      }),
    );

    expect(res.status).toBe(401);
  });

  it("creates, lists (masked, grouped by date filter), edits, disables and deletes", async () => {
    const created = await send("POST", "/api/stream-keys", entry());
    expect(created.status).toBe(201);
    const { key } = await created.json<{ key: { id: string; keyHint: string; source: string; updatedBy: string } }>();
    expect(key).toMatchObject({ keyHint: "…h-12", source: "admin", updatedBy: "dev@localhost" });

    await send("POST", "/api/stream-keys", entry({ date: "2026-12-25", network: "beta", key: "a1b2-c3d4-e5f6" }));
    const listRes = await admin("/api/stream-keys?date=2026-12-24");
    const text = await listRes.text();
    expect(text).not.toContain(KEY);
    expect(text).not.toContain("ciphertext");
    expect(JSON.parse(text).keys).toHaveLength(1);
    expect(JSON.parse(await (await admin("/api/stream-keys?from=2026-12-24")).text()).keys).toHaveLength(2);
    expect((await admin("/api/stream-keys?date=bad")).status).toBe(422);

    const edited = await send("PATCH", `/api/stream-keys/${key.id}`, {
      account: "Renamed",
      eventUrl: "https://example.com/events/1",
      status: "disabled",
    });

    expect(await edited.json()).toMatchObject({
      key: { account: "Renamed", status: "disabled", eventUrl: "https://example.com/events/1" },
    });

    const newKey = "AL-9999999999999999-0-ZyXwVu_ts-99";
    expect((await send("PATCH", `/api/stream-keys/${key.id}`, { key: newKey })).status).toBe(200);
    expect(await decryptKey(bindings(), key.id)).toBe(newKey);

    expect((await send("DELETE", `/api/stream-keys/${key.id}`)).status).toBe(204);
    expect((await send("DELETE", `/api/stream-keys/${key.id}`)).status).toBe(404);
  });

  it("validates input and detects duplicates", async () => {
    expect((await send("POST", "/api/stream-keys", entry({ key: "nope" }))).status).toBe(422);
    expect((await send("POST", "/api/stream-keys", entry({ date: "2026-02-31" }))).status).toBe(422);
    expect((await send("POST", "/api/stream-keys", entry())).status).toBe(201);
    expect((await send("POST", "/api/stream-keys", entry())).status).toBe(409);
    expect((await admin("/api/stream-keys", { method: "POST", body: "{" })).status).toBe(400);
  });

  it("requires the key again when the network changes, and moving onto a duplicate is a 409", async () => {
    const a = (await (await send("POST", "/api/stream-keys", entry())).json<{ key: { id: string } }>()).key;
    expect((await send("PATCH", `/api/stream-keys/${a.id}`, { network: "beta" })).status).toBe(422);

    expect((await send("PATCH", `/api/stream-keys/${a.id}`, { network: "beta", key: "a1b2-c3d4-e5f6" })).status).toBe(
      200,
    );

    await send("POST", "/api/stream-keys", entry({ date: "2026-12-25" }));

    expect(
      (await send("PATCH", `/api/stream-keys/${a.id}`, { network: "alpha", key: KEY, date: "2026-12-25" })).status,
    ).toBe(409);
  });

  it("lists from the stream's today in its time zone and says which day that is", async () => {
    const response = await send("GET", "/api/stream-keys?from=today");
    expect(response.status).toBe(200);
    const body = await response.json<{ today: string; timeZone: string }>();
    expect(body.today).toBe(new Intl.DateTimeFormat("en-CA", { timeZone: body.timeZone }).format(new Date()));
  });

  it("keeps used and purged keys read-only", async () => {
    const created = (await (await send("POST", "/api/stream-keys", entry())).json<{ key: { id: string } }>()).key;
    await env.DB.prepare("UPDATE stream_keys SET status = 'used' WHERE id = ?").bind(created.id).run();
    expect((await send("PATCH", `/api/stream-keys/${created.id}`, { account: "x y" })).status).toBe(409);
    expect((await send("PATCH", "/api/stream-keys/does-not-exist", { account: "x y" })).status).toBe(404);
  });

  it("does not serve intake on the admin host", async () => {
    expect((await admin("/v1/stream-keys", { method: "POST", body: "{}" })).status).toBe(404);
  });
});

const bindings = (overrides: Partial<Bindings> = {}) =>
  ({
    ...env,
    INTAKE_SECRET: SECRET,
    INTAKE_HOSTNAME: INTAKE_HOST,
    DEV_DISABLE_ACCESS: "true",
    ...overrides,
  }) as Bindings;

function tomorrow() {
  const date = new Date(Date.now() + 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bratislava" }).format(date);
}

const payload = (overrides: Record<string, unknown> = {}) => ({
  submissionId: crypto.randomUUID(),
  date: tomorrow(),
  network: "alpha",
  key: KEY,
  eventUrl: "",
  account: "Test Account",
  ...overrides,
});

async function intake(
  body: unknown,
  opts: {
    timestamp?: number;
    nonce?: string;
    secret?: string;
    host?: string;
    signature?: string;
    raw?: string;
    env?: Partial<Bindings>;
  } = {},
) {
  const raw = opts.raw ?? JSON.stringify(body);
  const timestamp = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const nonce = opts.nonce ?? crypto.randomUUID();
  const signature = opts.signature ?? (await signIntake(opts.secret ?? SECRET, timestamp, nonce, raw));

  return app.request(
    `https://${opts.host ?? INTAKE_HOST}/v1/stream-keys`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Intake-Timestamp": timestamp,
        "X-Intake-Nonce": nonce,
        "X-Intake-Signature": signature,
      },
      body: raw,
    },
    bindings(opts.env),
  );
}
