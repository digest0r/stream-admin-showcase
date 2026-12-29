/**
 * The media server's REST API (`shared/media-server-api.ts`) without any media: restreams, a playlist, outputs and a
 * clock. It keeps the two habits of a real server that the Worker has to cope with. A file can be played only once
 * its download is done, and a play command is accepted before that too, so accepted never means playing.
 */
import type { MediaFile, MediaOutput, MediaRestream } from "../shared/media-server-api.ts";
import { json, readBody, type SimRequest, type SimResponse } from "./http.ts";

export type MediaServerOptions = {
  password: string;
  /** How long a file takes to download before it can play. */
  downloadMs: number;
  /** How long every video plays. */
  videoMs: number;
};

type Playback = { file: MediaFile; startedAt: number };

type Restream = Omit<MediaRestream, "playing" | "playlist"> & {
  playlist: (MediaFile & { requestedAt: number })[];
  playback: Playback | null;
};

type Handler = (restream: Restream, request: SimRequest, id: string) => SimResponse;

export class MediaServer {
  readonly restreams = new Map<string, Restream>();
  readonly options: MediaServerOptions;
  private readonly now: () => number;
  private lastId = 0;

  /** What a restream's sub-resources answer to, by method and path pattern. */
  private readonly routes: [method: string, pattern: RegExp, handler: Handler][] = [
    ["GET", /^$/, (restream) => json(200, this.view(restream))],
    ["PUT", /^\/failover$/, (restream, request) => this.setFailover(restream, request)],
    ["POST", /^\/playlist$/, (restream, request) => this.addFile(restream, request)],
    ["PUT", /^\/playback$/, (restream, request) => this.play(restream, request)],
    ["POST", /^\/outputs$/, (restream, request) => this.addOutput(restream, request)],
    ["PUT", /^\/outputs$/, (restream, request) => this.enableOutputs(restream, request)],
    ["PUT", /^\/outputs\/([\w-]+)$/, (restream, request, id) => this.updateOutput(restream, request, id)],
    ["DELETE", /^\/outputs\/([\w-]+)$/, (restream, _request, id) => this.removeOutput(restream, id)],
    ["PUT", /^\/inputs\/([\w-]+)$/, (restream, request, id) => this.switchInput(restream, request, id)],
  ];

  constructor(options: MediaServerOptions, now: () => number = Date.now) {
    this.options = options;
    this.now = now;
  }

  handle(request: SimRequest): SimResponse {
    if (request.authorization !== `Bearer ${this.options.password}`) return json(401, { error: "unauthorized" });

    if (request.path === "/api/status") return json(200, { ok: true });

    const [, rawKey, rest = ""] = /^\/api\/restreams\/([^/]+)(\/.*)?$/.exec(request.path) ?? [];
    if (!rawKey) return json(404, { error: "not found" });

    const key = decodeURIComponent(rawKey);
    if (!rest && request.method === "PUT") return json(200, this.view(this.create(key)));

    const restream = this.restreams.get(key);
    if (!restream) return json(404, { error: "no such restream" });

    if (!rest && request.method === "DELETE") {
      this.restreams.delete(key);
      return json(204);
    }

    for (const [method, pattern, handler] of this.routes) {
      const match = method === request.method && pattern.exec(rest);
      if (match) return handler(restream, request, match[1] ?? "");
    }

    return json(404, { error: "not found" });
  }

  /** The restream for `key`, created when missing: overlapping requests get the same one. */
  create(key: string): Restream {
    const existing = this.restreams.get(key);
    if (existing) return existing;

    const restream: Restream = {
      id: this.nextId("rs"),
      key,
      failover: null,
      playlist: [],
      playback: null,
      outputs: [],
    };

    this.restreams.set(key, restream);
    return restream;
  }

  private setFailover(restream: Restream, request: SimRequest) {
    const { fileId } = readBody<{ fileId: string }>(request);
    if (!fileId) return json(422, { error: "fileId is required" });

    restream.failover = { id: this.nextId("in"), fileId, enabled: true };
    return json(204);
  }

  private addFile(restream: Restream, request: SimRequest) {
    const { fileId } = readBody<{ fileId: string }>(request);
    if (!fileId) return json(422, { error: "fileId is required" });

    if (!restream.playlist.some((file) => file.fileId === fileId))
      restream.playlist.push({ fileId, name: `${fileId}.mp4`, requestedAt: this.now() });

    return json(202);
  }

  private play(restream: Restream, request: SimRequest) {
    const { fileId } = readBody<{ fileId: string }>(request);
    const file = restream.playlist.find((entry) => entry.fileId === fileId);
    if (!file) return json(422, { error: "not in the playlist" });

    const downloaded = this.now() - file.requestedAt >= this.options.downloadMs;

    if (downloaded) restream.playback = { file: { fileId: file.fileId, name: file.name }, startedAt: this.now() };

    return json(202);
  }

  private addOutput(restream: Restream, request: SimRequest) {
    const { url, label = null, previewUrl = null } = readBody<MediaOutput>(request);
    if (!url) return json(422, { error: "url is required" });

    const output: MediaOutput = { id: this.nextId("out"), url, label, previewUrl, enabled: false };
    restream.outputs.push(output);
    return json(201, output);
  }

  private enableOutputs(restream: Restream, request: SimRequest) {
    const { enabled } = readBody<{ enabled: boolean }>(request);
    for (const output of restream.outputs) output.enabled = enabled === true;
    return json(204);
  }

  private updateOutput(restream: Restream, request: SimRequest, id: string) {
    const output = restream.outputs.find((candidate) => candidate.id === id);
    if (!output) return json(404, { error: "no such output" });

    const { url, label, previewUrl } = readBody<MediaOutput>(request);
    Object.assign(output, { url: url ?? output.url, label: label ?? output.label, previewUrl: previewUrl ?? null });
    return json(200, output);
  }

  private removeOutput(restream: Restream, id: string) {
    const index = restream.outputs.findIndex((output) => output.id === id);
    if (index < 0) return json(404, { error: "no such output" });

    restream.outputs.splice(index, 1);
    return json(204);
  }

  private switchInput(restream: Restream, request: SimRequest, id: string) {
    if (restream.failover?.id !== id) return json(404, { error: "no such input" });

    restream.failover.enabled = readBody<{ enabled: boolean }>(request).enabled === true;
    return json(204);
  }

  /** The restream as the API shows it: a video that has played to its end is no longer playing. */
  private view({ playback, playlist, ...restream }: Restream): MediaRestream {
    const playing = playback && this.now() - playback.startedAt < this.options.videoMs ? playback.file : null;

    return { ...restream, playlist: playlist.map(({ fileId, name }) => ({ fileId, name })), playing };
  }

  private nextId(prefix: string) {
    this.lastId += 1;
    return `${prefix}-${this.lastId}`;
  }
}
