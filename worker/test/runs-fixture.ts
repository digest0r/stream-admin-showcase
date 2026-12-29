import { env, fetchMock } from "cloudflare:test";
import { beforeAll, beforeEach } from "vitest";
import type { Bindings } from "../src/env";
import app from "../src/index";
import { installMediaServer, MEDIA_PASSWORD, media } from "./media-server-fake";
import { setSecret } from "./settings-helper";

/** Shared setup for the server run tests: Hetzner's catalog, a fake media server, the API helpers, empty tables. */

export const HETZNER = "https://api.hetzner.cloud";

export const ALPHA_KEY = "AL-1234567890abcdefgh";

export const catalog = {
  server_types: [
    {
      name: "cpx22",
      description: "CPX 22",
      cores: 2,
      memory: 4,
      disk: 80,
      architecture: "x86",
      prices: [
        { location: "fsn1", price_hourly: { gross: "0.0100" } },
        { location: "nbg1", price_hourly: { gross: "0.0100" } },
      ],
    },
    {
      name: "cax11",
      description: "CAX 11",
      cores: 2,
      memory: 4,
      disk: 40,
      architecture: "arm",
      prices: [{ location: "fsn1", price_hourly: { gross: "0.0050" } }],
    },
  ],
};

export const hetzner = () => fetchMock.get(HETZNER);

export const call = (path: string, init: RequestInit = {}) =>
  app.request(path, init, {
    ...env,
    DEV_DISABLE_ACCESS: "true",
    ACCESS_AUDIENCE: undefined,
    ACCESS_TEAM_DOMAIN: undefined,
  } as Bindings);

export const post = (path: string, body: unknown = {}) =>
  call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function allSecrets() {
  await setSecret("hetzner.api_token", "hetzner-token-1234");
  await setSecret("media.password", MEDIA_PASSWORD);
  await setSecret("cloudflare.tunnel_token", "tunnel-token-abcd1234");
}

export function mockCatalogAndFirewall() {
  hetzner().intercept({ path: "/v1/server_types?per_page=50" }).reply(200, catalog);

  hetzner()
    .intercept({ path: "/v1/firewalls?name=stream-admin-restream" })
    .reply(200, { firewalls: [{ id: 77 }] });
}

/** Registers the hooks every run test file needs: no network, empty run, key and settings tables. */
export function useRunsFixture() {
  beforeAll(() => {
    fetchMock.activate();
    fetchMock.disableNetConnect();
    installMediaServer();
  });

  beforeEach(async () => {
    media.reset();

    for (const table of ["run_events", "runs", "stream_keys", "secrets", "settings", "profile_settings"])
      await env.DB.prepare(`DELETE FROM ${table}`).run();
  });
}
