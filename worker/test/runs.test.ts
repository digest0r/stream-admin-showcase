import { env, fetchMock } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { MEDIA_PASSWORD } from "./media-server-fake";
import { allSecrets, call, catalog, hetzner, mockCatalogAndFirewall, post, useRunsFixture } from "./runs-fixture";
import { setSecret, setSetting } from "./settings-helper";

useRunsFixture();

describe("runs", () => {
  it("asks for missing secrets before doing anything", async () => {
    const res = await post("/api/runs");
    expect(res.status).toBe(422);
    const body = await res.json<{ error: string; notice: { code: string; params: { names: string } } }>();
    expect(body.error).toContain("Hetzner API token");

    // The dashboard translates the code; the English text stays as the fallback.
    expect(body.notice.code).toBe("config.missing");

    expect(body.notice.params.names).toContain("Hetzner API token");
  });

  it("requires a location", async () => {
    await allSecrets();
    const res = await post("/api/runs");
    expect(res.status).toBe(422);
    expect((await res.json<{ error: string }>()).error).toContain("location");
  });

  it("falls back to the next location, records what was used and labels the server for the expiry sweep", async () => {
    await allSecrets();
    await setSetting("hetzner.locations", ["fsn1", "nbg1"]);
    mockCatalogAndFirewall();

    hetzner()
      .intercept({ path: "/v1/servers", method: "POST" })
      .reply(412, { error: { code: "resource_unavailable", message: "unavailable" } });

    let created: Record<string, unknown> = {};

    hetzner()
      .intercept({ path: "/v1/servers", method: "POST" })
      .reply(201, (options) => {
        created = JSON.parse(String(options.body));
        return { server: { id: 4242, public_net: { ipv4: { ip: "203.0.113.9" } } } };
      });

    const res = await post("/api/runs", { date: "2026-11-20" });
    expect(res.status).toBe(201);

    const { run } = await res.json<{
      run: { state: string; serverId: string; serverType: string; location: string; hourlyPrice: number };
    }>();

    expect(run).toMatchObject({
      state: "PROVISIONING",
      serverId: "4242",
      serverType: "cpx22",
      location: "nbg1",
      hourlyPrice: 0.01,
    });

    expect(created).toMatchObject({
      server_type: "cpx22",
      location: "nbg1",
      image: "ubuntu-26.04",
      firewalls: [{ firewall: 77 }],
    });

    expect((created.labels as Record<string, string>).role).toBe("restream");
    expect(Number((created.labels as Record<string, string>).expires)).toBeGreaterThan(Date.now() / 1000);
    expect(String(created.user_data)).toContain("registry.example.com/media-server:1.0.0");

    const events = await env.DB.prepare("SELECT message, notice FROM run_events").all<{
      message: string;
      notice: string;
    }>();

    expect(events.results.some((event) => event.message.includes("fsn1 failed"))).toBe(true);
    expect(events.results.map((event) => JSON.parse(event.notice).code)).toContain("run.attempt_failed");
    expect(JSON.stringify(events.results)).not.toContain(MEDIA_PASSWORD);
  });

  it("refuses a second active run", async () => {
    await allSecrets();
    await setSetting("hetzner.locations", ["fsn1"]);
    mockCatalogAndFirewall();

    hetzner()
      .intercept({ path: "/v1/servers", method: "POST" })
      .reply(201, { server: { id: 1, public_net: { ipv4: { ip: "203.0.113.1" } } } });

    expect((await post("/api/runs")).status).toBe(201);
    const second = await post("/api/runs");
    expect(second.status).toBe(409);
  });

  it("marks the run FAILED when no type and location works, freeing the slot", async () => {
    await allSecrets();
    await setSetting("hetzner.locations", ["fsn1"]);
    mockCatalogAndFirewall();

    hetzner()
      .intercept({ path: "/v1/servers", method: "POST" })
      .reply(412, { error: { code: "resource_unavailable", message: "no capacity" } });

    expect((await post("/api/runs")).status).toBe(502);
    const row = await env.DB.prepare("SELECT state FROM runs").first<{ state: string }>();
    expect(row?.state).toBe("FAILED");

    expect(
      await env.DB.prepare("SELECT COUNT(*) AS n FROM runs WHERE state NOT IN ('DONE','FAILED')").first<{
        n: number;
      }>(),
    ).toEqual({ n: 0 });
  });

  it("alerts when a server ordered from the dashboard cannot be created", async () => {
    await env.DB.prepare("DELETE FROM alert_deliveries").run();
    await allSecrets();
    await setSecret("alerts.slack_webhook", "https://hooks.slack.com/services/T001/B001/test-webhook");

    fetchMock
      .get("https://hooks.slack.com")
      .intercept({ path: "/services/T001/B001/test-webhook", method: "POST" })
      .reply(200, "ok");

    await setSetting("hetzner.locations", ["fsn1"]);
    mockCatalogAndFirewall();

    hetzner()
      .intercept({ path: "/v1/servers", method: "POST" })
      .reply(412, { error: { code: "resource_unavailable", message: "no capacity" } });

    expect((await post("/api/runs")).status).toBe(502);
    const run = await env.DB.prepare("SELECT id FROM runs").first<{ id: string }>();

    expect(await env.DB.prepare("SELECT incident, provider FROM alert_deliveries").all()).toMatchObject({
      results: [{ incident: `create:${run?.id}`, provider: "slack" }],
    });
  });

  it("tears down: deletes the server, confirms it is gone, ends the run", async () => {
    await allSecrets();

    await env.DB.prepare(
      "INSERT INTO runs (id, date, state, server_id) VALUES ('r1', '2026-11-20', 'READY', '4242')",
    ).run();

    hetzner().intercept({ path: "/v1/servers/4242", method: "DELETE" }).reply(200, { action: {} });

    hetzner()
      .intercept({ path: "/v1/servers/4242", method: "GET" })
      .reply(404, { error: { code: "not_found", message: "gone" } });

    const res = await post("/api/runs/r1/teardown");
    expect(res.status).toBe(200);
    expect((await res.json<{ run: { state: string; deletedAt: string } }>()).run.state).toBe("DONE");
  });

  it("keeps the run in TEARDOWN when Hetzner fails, so it still blocks a new server and can be retried", async () => {
    await allSecrets();

    await env.DB.prepare(
      "INSERT INTO runs (id, date, state, server_id) VALUES ('r1', '2026-11-20', 'READY', '4242')",
    ).run();

    hetzner()
      .intercept({ path: "/v1/servers/4242", method: "DELETE" })
      .reply(500, { error: { code: "server_error", message: "boom" } });

    expect((await post("/api/runs/r1/teardown")).status).toBe(502);
    expect((await env.DB.prepare("SELECT state FROM runs").first<{ state: string }>())?.state).toBe("TEARDOWN");
  });

  it("serves the Hetzner catalog: x86 only", async () => {
    await allSecrets();
    hetzner().intercept({ path: "/v1/server_types?per_page=50" }).reply(200, catalog);

    hetzner()
      .intercept({ path: "/v1/locations" })
      .reply(200, { locations: [{ name: "fsn1", city: "Falkenstein", country: "DE", id: 1 }] });

    const data = await (await call("/api/hetzner/catalog")).json<{
      serverTypes: { name: string; locations: unknown[] }[];
      locations: unknown[];
    }>();

    expect(data.serverTypes.map((type) => type.name)).toEqual(["cpx22"]);
    expect(data.serverTypes[0].locations).toHaveLength(2);
    expect(data.locations).toEqual([{ name: "fsn1", city: "Falkenstein", country: "DE" }]);
  });
});
