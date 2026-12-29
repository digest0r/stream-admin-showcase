import { describe, expect, it } from "vitest";
import { validateSetting } from "../src/config";

describe("settings validation", () => {
  it("accepts the default stream schedule values", () => {
    expect(validateSetting("stream.decision_time", "17:30")).toBeNull();
    expect(validateSetting("stream.start_time", "20:00")).toBeNull();
  });

  it("validates the rundown offsets", () => {
    const rundown = { init: -600, "refresh-1": -300, "refresh-2": -60, enable: -15, play: 13, "disable-failover": 20 };
    expect(validateSetting("stream.rundown", rundown)).toBeNull();
    expect(validateSetting("stream.rundown", { ...rundown, play: -100 })).not.toBeNull();
  });

  it("rejects malformed times and unknown fields", () => {
    expect(validateSetting("stream.start_time", "8pm")).toMatch(/HH:MM/);
    expect(validateSetting("not.a.setting", "value")).toBe("Unknown setting");
  });

  it("allows only string arrays for location settings", () => {
    expect(validateSetting("hetzner.locations", ["nbg1", "fsn1"])).toBeNull();
    expect(validateSetting("hetzner.locations", [123])).toMatch(/identifiers/);
  });

  it("strictly validates values that reach deployment APIs", () => {
    expect(validateSetting("stream.timezone", "Europe/Bratislava")).toBeNull();
    expect(validateSetting("stream.timezone", "Europe/Nowhere")).toMatch(/IANA/);
    expect(validateSetting("media.image", "ghcr.io/example/media-server:1.2.3")).toBeNull();
    expect(validateSetting("media.image", "ghcr.io/example/media-server")).toMatch(/with a tag/);
    expect(validateSetting("media.image", "media-server:1.0; rm -rf /")).toMatch(/with a tag/);
    expect(validateSetting("media.url", "http://localhost:9000")).toBeNull();
    expect(validateSetting("media.url", "http://media.example.com")).toMatch(/https/);
    expect(validateSetting("hetzner.server_type", "cpx22")).toBeNull();
    expect(validateSetting("hetzner.server_type", "cpx22;bad")).toMatch(/identifier/);
    expect(validateSetting("google.playlist_sheet_id", "abc_def-12345")).toBeNull();
    expect(validateSetting("google.playlist_sheet_id", "bad id")).toMatch(/Google ID/);
  });
});

describe("setting scopes", () => {
  it("stores profile settings for the default profile and instance settings for the instance", async () => {
    const { env } = await import("cloudflare:test");
    const { readConfig, writeSetting } = await import("../src/config");
    for (const table of ["settings", "profile_settings"]) await env.DB.prepare(`DELETE FROM ${table}`).run();
    expect(await writeSetting(env.DB, "stream.start_time", "19:30")).toBeNull();
    expect(await writeSetting(env.DB, "media.url", "https://node.example.test")).toBeNull();

    expect(await env.DB.prepare("SELECT profile_id, key FROM profile_settings").all()).toMatchObject({
      results: [{ profile_id: "default", key: "stream.start_time" }],
    });

    expect(await env.DB.prepare("SELECT key FROM settings").all()).toMatchObject({ results: [{ key: "media.url" }] });

    // A profile key left in the instance table (or the reverse) is ignored, not read twice.
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('stream.start_time', '\"06:00\"')").run();

    const config = await readConfig(env.DB);
    expect(config.schedule.startTime).toBe("19:30");
    expect(config.media.url).toBe("https://node.example.test");
  });
});

describe("settings view", () => {
  it("says which secrets and settings apply for the chosen playlist source", async () => {
    const { env } = await import("cloudflare:test");
    const { readSettingsView, writeSetting } = await import("../src/config");
    for (const table of ["settings", "profile_settings", "secrets"]) await env.DB.prepare(`DELETE FROM ${table}`).run();

    let view = await readSettingsView(env.DB);

    expect(view.integrations.media).toMatchObject({
      secrets: ["media.password"],
      settings: ["media.image", "media.restream_key"],
      missing: ["media.password"],
    });

    expect(view.integrations.google).toMatchObject({ optional: true, configured: true, missing: [] });
    expect(view.scopes).toMatchObject({ "stream.start_time": "profile", "media.url": "instance" });
    expect(view.rundown).toMatchObject({ readyBy: "refresh-2", minLeadMinutes: 15 });

    await writeSetting(env.DB, "stream.playlist_source", "sheet");
    view = await readSettingsView(env.DB);
    expect(view.integrations.google).toMatchObject({ optional: false, configured: false });

    await writeSetting(env.DB, "stream.playlist_source", "database");
    await writeSetting(env.DB, "google.drive_logs_folder_id", "LOGSFOLDER123");

    expect((await readSettingsView(env.DB)).integrations.google).toMatchObject({
      optional: false,
      missing: ["google.service_account"],
    });
  });
});
