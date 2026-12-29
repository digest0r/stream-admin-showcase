import { env, fetchMock } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readConfig } from "../src/config";
import { encryptSecret } from "../src/crypto";
import type { Bindings } from "../src/env";
import { playlistSource } from "../src/events/playlist-source";
import { setSetting } from "./settings-helper";

const DATE = "2026-11-20";
const bindings = env as Bindings;
const SHEET = "/v4/spreadsheets/sheet123456789/values/Playlist";
const source = async (kind: "sheet" | "database") => playlistSource(bindings, await readConfig(env.DB), kind);

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

beforeEach(async () => {
  for (const table of ["secrets", "settings", "profile_settings", "schedule_entries", "videos"])
    await env.DB.prepare(`DELETE FROM ${table}`).run();
});

describe("in-app schedule source", () => {
  it("answers no stream, failed or stream from the scheduled video", async () => {
    await setSetting("stream.start_time", "19:45");
    const read = async () => (await source("database")).read(DATE);
    expect(await read()).toMatchObject({ kind: "no-stream", reason: { code: "day.no_scheduled_video" } });

    await env.DB.prepare(
      "INSERT INTO videos (id, name, video_link, failover_link) VALUES ('draft', 'Draft', 'PLAYLISTFILE1', 'FAILOVERFILE1')",
    ).run();

    await env.DB.prepare("INSERT INTO schedule_entries (date, video_id) VALUES (?, 'draft')").bind(DATE).run();

    expect(await read()).toEqual({
      kind: "failed",
      reason: { code: "day.incomplete_video" },
      startTime: "19:45",
      videoName: "Draft",
    });

    await env.DB.prepare("UPDATE videos SET duration_seconds = 500, hidden = 1 WHERE id = 'draft'").run();
    expect(await read()).toMatchObject({ kind: "failed", reason: { code: "day.hidden_video" } });

    await env.DB.prepare("UPDATE videos SET hidden = 0 WHERE id = 'draft'").run();

    expect(await read()).toEqual({
      kind: "stream",
      startTime: "19:45",
      videoName: "Draft",
      playlistUrl: "PLAYLISTFILE1",
      failoverUrl: "FAILOVERFILE1",
    });
  });
});

describe("playlist sheet source", () => {
  it("is not configured without a sheet ID and tab name, and then touches nothing", async () => {
    expect(await (await source("sheet")).read(DATE)).toEqual({ kind: "not-configured" });
  });

  it("reads the date's row, with a start time written in the date cell", async () => {
    await setUpSheet();
    serveSheet([["2026-11-20 18:00", "Video", "PLAYLIST_URL", "FAILOVER_URL"]]);

    expect(await (await source("sheet")).read(DATE)).toEqual({
      kind: "stream",
      startTime: "18:00",
      videoName: "Video",
      playlistUrl: "PLAYLIST_URL",
      failoverUrl: "FAILOVER_URL",
    });
  });
});

async function setUpSheet() {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign"],
  )) as CryptoKeyPair;

  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
  let binary = "";
  for (const byte of der) binary += String.fromCharCode(byte);

  const account = JSON.stringify({
    client_email: "sa@test.iam.gserviceaccount.com",
    private_key: `-----BEGIN PRIVATE KEY-----\n${btoa(binary)}\n-----END PRIVATE KEY-----\n`,
  });

  const encrypted = await encryptSecret(account, env.MASTER_KEY, "google.service_account");

  await env.DB.prepare(
    "INSERT OR REPLACE INTO secrets (name, ciphertext, iv, last4, updated_by) VALUES (?, ?, ?, '', 'test')",
  )
    .bind("google.service_account", encrypted.ciphertext, encrypted.iv)
    .run();

  await setSetting("google.playlist_sheet_id", "sheet123456789");
  await setSetting("google.playlist_sheet_name", "Playlist");

  fetchMock
    .get("https://oauth2.googleapis.com")
    .intercept({ path: "/token", method: "POST" })
    .reply(200, { access_token: "tok", expires_in: 3600 })
    .persist();
}

/** Serves the sheet rows once. */
function serveSheet(rows: string[][]) {
  fetchMock.get("https://sheets.googleapis.com").intercept({ path: SHEET }).reply(200, { values: rows });
}
