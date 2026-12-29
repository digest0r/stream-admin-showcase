import { env, fetchMock } from "cloudflare:test";
import { beforeAll, beforeEach } from "vitest";
import type { Bindings } from "../src/env";
import { zonedEpoch } from "../src/events/day";
import type { Clock } from "../src/events/engine";
import { installMediaServer, MEDIA_PASSWORD, media } from "./media-server-fake";
import { setSecret, setSetting } from "./settings-helper";

/** Shared setup for the automation tests: one stream day, a fake media server, a fake clock. */

export const HETZNER = "https://api.hetzner.cloud";

export const DATE = "2026-11-20";
export const TZ = "Europe/Bratislava";
export const START = zonedEpoch(DATE, "20:00", TZ);
export const bindings = env as Bindings;
export const hetzner = () => fetchMock.get(HETZNER);

export async function testServiceAccount() {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign"],
  )) as CryptoKeyPair;

  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
  let binary = "";
  for (const byte of der) binary += String.fromCharCode(byte);

  return JSON.stringify({
    client_email: "sa@test.iam.gserviceaccount.com",
    private_key: `-----BEGIN PRIVATE KEY-----\n${btoa(binary)}\n-----END PRIVATE KEY-----\n`,
  });
}

export const fakeClock = (start: number): Clock & { t: number } => {
  const clock = {
    t: start,
    now: () => clock.t,
    sleep: async (ms: number) => {
      clock.t += ms;
    },
  };

  return clock;
};

/** Registers the hooks every automation test file needs: no network, fake media server, empty tables, auto mode on. */
export function useAutomationFixture() {
  beforeAll(() => {
    fetchMock.activate();
    fetchMock.disableNetConnect();
    installMediaServer();
  });

  beforeEach(async () => {
    media.reset();
    media.prepare();

    for (const table of [
      "stream_events",
      "run_events",
      "runs",
      "stream_keys",
      "secrets",
      "settings",
      "profile_settings",
      "schedule_entries",
      "videos",
    ])
      await env.DB.prepare(`DELETE FROM ${table}`).run();

    await setSecret("media.password", MEDIA_PASSWORD);
    await setSetting("stream.auto_mode", "true");
    await setSetting("stream.timezone", TZ);
  });
}
