import { env, fetchMock } from "cloudflare:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import type { Bindings } from "../src/env";
import { zonedParts } from "../src/events/day";
import app from "../src/index";

const TEAM = "https://team.example.com";
const AUD = "test-audience";
const SECRET = "super-secret-token-value-1234";

let privateKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  fetchMock.activate();
  fetchMock.disableNetConnect();

  fetchMock
    .get(TEAM)
    .intercept({ path: "/cdn-cgi/access/certs" })
    .reply(200, { keys: [jwk] })
    .persist();
});

const authed = async (path: string, init: RequestInit = {}) => call(path, init, { DEV_DISABLE_ACCESS: "true" });

describe("Access guard", () => {
  it("rejects a request without the header", async () => {
    expect((await call("/api/settings")).status).toBe(401);
  });

  it("rejects a forged JWT", async () => {
    const res = await call("/api/settings", { headers: { "Cf-Access-Jwt-Assertion": "a.b.c" } });
    expect(res.status).toBe(401);
  });

  it("rejects a JWT with the wrong audience", async () => {
    const res = await call("/api/settings", { headers: { "Cf-Access-Jwt-Assertion": await sign(undefined, "other") } });
    expect(res.status).toBe(401);
  });

  it("accepts a valid JWT", async () => {
    expect(
      (
        await call("/api/auth/context", {
          headers: { "Cf-Access-Jwt-Assertion": await sign() },
        })
      ).status,
    ).toBe(200);
  });

  it("fails closed when Access is not configured", async () => {
    const res = await call("/api/settings", {}, { ACCESS_AUDIENCE: undefined, ACCESS_TEAM_DOMAIN: undefined });
    expect(res.status).toBe(500);
  });

  it("lets requests through with the dev flag", async () => {
    const res = await call(
      "/api/settings",
      {},
      { ACCESS_AUDIENCE: undefined, ACCESS_TEAM_DOMAIN: undefined, DEV_DISABLE_ACCESS: "true" },
    );

    expect(res.status).toBe(200);
  });
});

describe("secrets and settings API", () => {
  it("stores secrets encrypted and never returns them", async () => {
    expect((await put("/api/secrets/hetzner.api_token", { value: SECRET })).status).toBe(204);
    const body = await (await authed("/api/settings")).text();
    expect(body).not.toContain(SECRET);
    expect(body).toContain("hetzner.api_token");

    const row = await env.DB.prepare("SELECT ciphertext, updated_by FROM secrets WHERE name = ?")
      .bind("hetzner.api_token")
      .first<{ ciphertext: string; updated_by: string }>();

    expect(row?.ciphertext).toBeTruthy();
    expect(row?.ciphertext).not.toBe(SECRET);
    expect(row?.updated_by).toBe("dev@localhost");
  });

  it("clears a secret", async () => {
    await put("/api/secrets/hetzner.api_token", { value: SECRET });
    expect((await authed("/api/secrets/hetzner.api_token", { method: "DELETE" })).status).toBe(204);
    const data = await (await authed("/api/settings")).json<{ secrets: { name: string }[] }>();
    expect(data.secrets.find((secret) => secret.name === "hetzner.api_token")).toBeUndefined();
  });

  it("rejects unknown secrets and settings with 422", async () => {
    expect((await put("/api/secrets/nope", { value: SECRET })).status).toBe(422);
    const unknown = await put("/api/settings/nope", { value: "x" });
    expect(unknown.status).toBe(422);
    expect(await unknown.json()).toMatchObject({ notice: { code: "config.unknown_setting", params: { key: "nope" } } });
  });

  it("rejects invalid JSON with 400", async () => {
    expect((await put("/api/settings/stream.timezone", "{not json")).status).toBe(400);
  });

  it("rejects an oversized body with 413", async () => {
    const res = await authed("/api/settings/stream.timezone", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "Content-Length": "100000" },
      body: JSON.stringify({ value: "x" }),
    });

    expect(res.status).toBe(413);
  });

  it("reports a bad MASTER_KEY clearly", async () => {
    const res = await call(
      "/api/secrets/hetzner.api_token",
      { method: "PUT", body: JSON.stringify({ value: SECRET }) },
      { MASTER_KEY: "bad", DEV_DISABLE_ACCESS: "true" },
    );

    expect(res.status).toBe(500);

    expect(await res.json()).toEqual({
      error: "MASTER_KEY is missing or invalid",
      notice: { code: "config.master_key" },
    });
  });
});

describe("automation API", () => {
  it("describes today's plan with every step still to do before the decision", async () => {
    await env.DB.prepare("DELETE FROM stream_events").run();

    const body = (await (await authed("/api/automation")).json()) as {
      today: { date: string; startAt: string; steps: { id: string; at: string; done: boolean }[] };
    };

    expect(body.today.steps.map((step) => step.id)).toEqual([
      "init",
      "refresh-1",
      "refresh-2",
      "enable",
      "play",
      "disable-failover",
    ]);

    expect(body.today.steps.every((step) => !step.done)).toBe(true);
    expect(Date.parse(body.today.steps[0]!.at)).toBe(Date.parse(body.today.startAt) - 10 * 60_000);
  });

  it("starts an ended day over, but not one in progress or with a server", async () => {
    const today = zonedParts(Date.now(), "Europe/Bratislava").date;
    const reset = () => authed("/api/automation/reset-today", { method: "POST", body: "{}" });
    await env.DB.prepare("DELETE FROM stream_events").run();
    await env.DB.prepare("DELETE FROM runs").run();
    expect((await reset()).status).toBe(409);

    await env.DB.prepare("INSERT INTO stream_events (date, status, start_time) VALUES (?, 'RUNNING', '15:30')")
      .bind(today)
      .run();

    expect((await reset()).status).toBe(409);

    await env.DB.prepare("UPDATE stream_events SET status = 'DONE'").run();
    await env.DB.prepare("INSERT INTO runs (id, date, state) VALUES ('live', ?, 'READY')").bind(today).run();
    expect((await reset()).status).toBe(409);

    await env.DB.prepare("UPDATE runs SET state = 'DONE'").run();
    expect((await reset()).status).toBe(204);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM stream_events").first()).toEqual({ n: 0 });
  });

  it("decides now only with automatic mode on, a playlist sheet and no decision yet", async () => {
    const today = zonedParts(Date.now(), "Europe/Bratislava").date;

    const decideNow = async () => {
      const response = await authed("/api/automation/decide-now", { method: "POST", body: "{}" });
      return [response.status, ((await response.json()) as { notice?: { code: string } }).notice?.code];
    };

    await env.DB.prepare("DELETE FROM stream_events").run();
    await env.DB.prepare("DELETE FROM settings").run();
    await env.DB.prepare("DELETE FROM profile_settings").run();
    expect(await decideNow()).toEqual([409, "http.auto_off"]);
    await put("/api/settings/stream.auto_mode", { value: "true" });
    await put("/api/settings/stream.playlist_source", { value: "sheet" });
    expect(await decideNow()).toEqual([409, "http.no_sheet"]);
    await env.DB.prepare("INSERT INTO stream_events (date, status) VALUES (?, 'SKIPPED')").bind(today).run();
    expect(await decideNow()).toEqual([409, "http.already_decided"]);
  });
});

const sign = (claims: Record<string, unknown> = { email: "me@example.com" }, audience = AUD) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(TEAM)
    .setAudience(audience)
    .setExpirationTime("5m")
    .sign(privateKey);

const call = (path: string, init: RequestInit = {}, overrides: Partial<Bindings> = {}) =>
  app.request(path, init, { ...env, ...overrides } as Bindings);

const put = (path: string, body: unknown) =>
  authed(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
