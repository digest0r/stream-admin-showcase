import { env, fetchMock } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readConfig } from "../src/config";
import type { Bindings } from "../src/env";
import { openRestream, PLAY_VERIFY_MS, type Restream } from "../src/restream";
import { buildOutputUrl } from "../src/stream-keys/destinations";
import { insertKey } from "../src/stream-keys/store";
import { installMediaServer, MEDIA_PASSWORD, media } from "./media-server-fake";
import { setSecret } from "./settings-helper";

const DATE = "2026-11-20";
const bindings = env as Bindings;
const ALPHA_KEY = "AL-1234567890abcdefgh";
const CUSTOM_URL = "rtmp://ingest.example.com/room-12/abcd-1234-efgh";
const noSleep = async () => {};

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
  installMediaServer();
});

beforeEach(async () => {
  media.reset();
  media.prepare();

  for (const table of ["run_events", "runs", "stream_keys", "secrets"])
    await env.DB.prepare(`DELETE FROM ${table}`).run();

  await setSecret("media.password", MEDIA_PASSWORD);

  await env.DB.prepare("INSERT INTO runs (id, date, state, server_id) VALUES ('r1', ?, 'READY', '4242')")
    .bind(DATE)
    .run();
});

describe("restream", () => {
  it("opens only for a READY run", async () => {
    await env.DB.prepare("UPDATE runs SET state = 'PROVISIONING'").run();
    expect(await openRestream(bindings, await readConfig(env.DB), "r1")).toMatchObject({ ok: false, status: 409 });
    expect(await openRestream(bindings, await readConfig(env.DB), "nope")).toMatchObject({ ok: false, status: 404 });
  });

  it("builds output URLs from the network base, keeping a full RTMP URL as it is", () => {
    expect(buildOutputUrl("rtmps://ingest.alpha.example:443/live", ALPHA_KEY)).toBe(
      `rtmps://ingest.alpha.example:443/live/${ALPHA_KEY}`,
    );

    expect(buildOutputUrl("", CUSTOM_URL)).toBe(CUSTOM_URL);
  });

  it("syncs one disabled output per active stream key and never logs the key", async () => {
    for (const [network, key] of [
      ["alpha", ALPHA_KEY],
      ["custom", CUSTOM_URL],
    ] as const)
      await insertKey(bindings, { date: DATE, network, key, eventUrl: "", account: "Test" }, { source: "admin" });

    const summary = await (await open()).setup({});
    expect(summary).toMatchObject({ added: 2, failed: 0 });

    expect(media.restream?.outputs.map((output) => [output.url, output.enabled])).toEqual([
      [`rtmps://ingest.alpha.example:443/live/${ALPHA_KEY}`, false],
      [CUSTOM_URL, false],
    ]);

    const log = (await events()).join("\n");
    expect(log).not.toContain(ALPHA_KEY);
    expect(log).not.toContain("abcd-1234-efgh");
  });

  it("reports play as done only when the file is really playing", async () => {
    const restream = await open();
    let slept = 0;

    expect(
      await restream.play(undefined, async (ms) => {
        slept += ms;
      }),
    ).toEqual({
      ok: false,
      message: "The server accepted the play command, but nothing is playing yet",
      notice: { code: "restream.nothing_playing" },
    });

    expect(slept).toBe(PLAY_VERIFY_MS);
    media.finishDownloads();
    expect(await restream.play(undefined, noSleep)).toMatchObject({ ok: true, message: "Playing" });
    expect(await restream.isPlaying()).toBe(true);
  });

  it("refuses to play a file that is not in the playlist", async () => {
    media.finishDownloads();

    expect(await (await open()).play("OTHERFILE12", noSleep)).toEqual({
      ok: false,
      message: "That file is not in the playlist",
      notice: { code: "restream.not_in_playlist" },
    });
  });

  it("creates the restream once and reuses it on the next sync", async () => {
    media.reset();
    const files = { playlistFileId: "PLAYLISTFILE1", failoverFileId: "FAILOVERFILE1" };
    const first = await (await open()).setup(files);
    const second = await (await open()).setup(files);
    expect(media.server.restreams.size).toBe(1);
    expect(second.restreamId).toBe(first.restreamId);
    expect(await env.DB.prepare("SELECT restream_id FROM runs").first()).toEqual({ restream_id: first.restreamId });
    expect(media.restream).toMatchObject({ playlist: [{ fileId: "PLAYLISTFILE1" }] });
  });

  it("checks playback with one request, and tells idle from a missing restream", async () => {
    const restream = await open();
    expect(await restream.isPlaying()).toBe(false);
    expect(media.calls).toHaveLength(1);
    await restream.remove();
    expect(await restream.isPlaying()).toBeNull();
    expect(await restream.status()).toEqual({ restream: false });
  });

  it("disables the failover input once", async () => {
    const restream = await open();
    expect(await restream.disableFailover()).toBe(1);
    expect(await restream.disableFailover()).toBe(0);
  });

  it("shows outputs by label only", async () => {
    media.addOutput("o1", true, "alpha Test", `rtmp://x/${ALPHA_KEY}`);
    const status = await (await open()).status();
    expect(JSON.stringify(status)).not.toContain(ALPHA_KEY);
    expect(status).toMatchObject({ restream: true, outputs: [{ id: "o1", label: "alpha Test", enabled: true }] });
  });

  it("names the day's key each output belongs to", async () => {
    const { id } = await insertKey(
      bindings,
      { date: DATE, network: "alpha", key: ALPHA_KEY, eventUrl: "", account: "Test" },
      { source: "admin" },
    ).then((result) => (result.ok ? result.row : Promise.reject(new Error(result.reason))));

    await (await open()).setup({});
    media.addOutput("stray", false, "alpha Old");

    const status = await (await open()).status();
    expect(JSON.stringify(status)).not.toContain(ALPHA_KEY);
    expect(status.restream && status.outputs.map((output) => output.keyId)).toEqual([id, null]);
  });
});

describe("removing an output without a key", () => {
  it("removes an output no key of the day matches, and keeps a key's output", async () => {
    await insertKey(
      bindings,
      { date: DATE, network: "alpha", key: ALPHA_KEY, eventUrl: "", account: "Test" },
      { source: "admin" },
    );

    await (await open()).setup({});
    const keyOutput = media.restream!.outputs[0]!;
    media.addOutput("stray", false, "alpha Old");

    expect(await (await open()).removeStrayOutput(keyOutput.id)).toMatchObject({ code: "restream.output_has_key" });
    expect(await (await open()).removeStrayOutput("nope")).toMatchObject({ code: "restream.output_not_found" });
    expect(await (await open()).removeStrayOutput("stray")).toBeNull();
    expect(media.restream?.outputs).toEqual([keyOutput]);
  });
});

async function open(): Promise<Restream> {
  const opened = await openRestream(bindings, await readConfig(env.DB), "r1");
  if (!opened.ok) throw new Error(opened.error);

  return opened.restream;
}

const events = async () =>
  (await env.DB.prepare("SELECT message FROM run_events ORDER BY id").all<{ message: string }>()).results.map(
    (row) => row.message,
  );
