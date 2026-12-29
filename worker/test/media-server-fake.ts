import { fetchMock } from "cloudflare:test";
import { MediaServer } from "../../simulator/media-server.ts";

export const MEDIA_URL = "https://media.example.com";
export const MEDIA_PASSWORD = "media-password-1234";
export const RESTREAM_KEY = "live";

/** The simulator's media server behind `fetchMock`, with switches for the failures the tests need. */
export const media = {
  server: newServer(),
  /** How many of the next requests fail with HTTP 503. */
  failNext: 0,
  /** Every request as "METHOD path", in order. */
  calls: [] as string[],
  bodies: [] as Record<string, unknown>[],

  /** A fresh server whose files never finish downloading, so a play command is accepted and nothing plays. */
  reset() {
    Object.assign(this, { server: newServer(), failNext: 0, calls: [], bodies: [] });
  },

  /** A restream that already has its video and failover file, as after the first setup step. */
  prepare() {
    const restream = this.server.create(RESTREAM_KEY);
    restream.failover = { id: "failover", fileId: "FAILOVERFILE1", enabled: true };
    restream.playlist = [{ fileId: "PLAYLISTFILE1", name: "video.mp4", requestedAt: Date.now() }];
    return restream;
  },

  get restream() {
    return this.server.restreams.get(RESTREAM_KEY);
  },

  /** Finishes every download, so the next play command really starts the file. */
  finishDownloads() {
    this.server.options.downloadMs = 0;
  },

  startPlaying() {
    const { restream } = this;
    if (restream) restream.playback = { file: { fileId: "PLAYLISTFILE1", name: "video.mp4" }, startedAt: Date.now() };
  },

  addOutput(id: string, enabled: boolean, label = id, url = `rtmp://example.test/${id}`) {
    this.restream?.outputs.push({ id, url, label, previewUrl: null, enabled });
  },
};

export function installMediaServer() {
  for (const method of ["GET", "PUT", "POST", "DELETE"])
    fetchMock
      .get(MEDIA_URL)
      .intercept({ path: /^\/api\//, method })
      .reply((options) => {
        const body = options.body ? String(options.body) : undefined;
        media.calls.push(`${method} ${options.path}`);
        media.bodies.push(body ? JSON.parse(body) : {});

        if (media.failNext > 0) {
          media.failNext--;
          return { statusCode: 503, data: "unavailable" };
        }

        const authorization = new Headers(options.headers as Record<string, string>).get("Authorization") ?? undefined;
        const response = media.server.handle({ method, path: options.path, authorization, body });
        return { statusCode: response.status, data: response.body === undefined ? "" : JSON.stringify(response.body) };
      })
      .persist();
}

function newServer() {
  return new MediaServer({
    password: MEDIA_PASSWORD,
    downloadMs: Number.POSITIVE_INFINITY,
    videoMs: Number.POSITIVE_INFINITY,
  });
}
