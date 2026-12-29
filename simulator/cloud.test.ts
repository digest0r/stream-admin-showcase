import assert from "node:assert/strict";
import { test } from "node:test";
import type { MediaRestream } from "../shared/media-server-api.ts";
import { SimulatedCloud } from "./cloud.ts";

const PASSWORD = "media-password-1234";
const RESTREAM = "/api/restreams/live";

test("the media server answers only between the end of the boot and the server's deletion", () => {
  const { call, wait, id } = rent();
  assert.equal(call("GET", "/api/status").status, 502);

  wait(20_000);
  assert.equal(call("GET", "/api/status").status, 200);
  assert.equal(call("GET", "/api/status", undefined, "wrong").status, 401);

  assert.equal(call("DELETE", `/hetzner/v1/servers/${id}`).status, 200);
  assert.equal(call("GET", `/hetzner/v1/servers/${id}`).status, 404);
  assert.equal(call("GET", "/api/status").status, 502);
});

test("a play command is accepted before the download is done, but only a downloaded file plays, once to its end", () => {
  const { call, wait } = rent();
  const playing = () => (call("GET", RESTREAM).body as MediaRestream).playing?.fileId ?? null;
  const play = () => call("PUT", `${RESTREAM}/playback`, { fileId: "VIDEO" }).status;

  wait(20_000);
  call("PUT", RESTREAM);
  assert.equal(play(), 422);

  call("POST", `${RESTREAM}/playlist`, { fileId: "VIDEO" });
  assert.equal(play(), 202);
  assert.equal(playing(), null);

  wait(15_000);
  assert.equal(play(), 202);
  assert.equal(playing(), "VIDEO");

  wait(120_000);
  assert.equal(playing(), null);
});

test("servers are listed by label, as the hard-stop sweep asks for them", () => {
  const { call } = rent();

  const listed = (selector: string) =>
    (call("GET", `/hetzner/v1/servers?label_selector=${encodeURIComponent(selector)}`).body as { servers: unknown[] })
      .servers.length;

  assert.equal(listed("role=restream"), 1);
  assert.equal(listed("role=other"), 0);
});

/** A cloud with one ordered server and a clock that moves only when told to. */
function rent() {
  let now = 0;
  const cloud = new SimulatedCloud({ bootMs: 20_000, downloadMs: 15_000, videoMs: 120_000 }, () => now);

  const call = (method: string, path: string, body?: unknown, password = PASSWORD) =>
    cloud.handle({
      method,
      path,
      authorization: `Bearer ${password}`,
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const created = call("POST", "/hetzner/v1/servers", {
    name: "restream",
    labels: { role: "restream" },
    user_data: `printf 'MEDIA_PASSWORD=%s\\n' '${PASSWORD}' > /etc/media-server.env`,
  });

  return {
    call,
    id: (created.body as { server: { id: number } }).server.id,
    wait: (ms: number) => {
      now += ms;
    },
  };
}
