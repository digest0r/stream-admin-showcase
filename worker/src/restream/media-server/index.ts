/** The media server backend: the port's operations mapped onto a small REST API (served locally by `simulator/`). */
import type { MediaRestream } from "../../../../shared/media-server-api";
import type { RestreamBackend } from "../backend";
import { bootScript, passwordOk } from "./boot-script";
import { request } from "./client";

const at = (key: string, rest = "") => `/restreams/${encodeURIComponent(key)}${rest}`;

export const mediaServerBackend: RestreamBackend = {
  passwordOk,
  passwordRule: "The media server password must be 12-128 characters from A-Z a-z 0-9 _ . ~ + = -",
  bootScript,

  async ping(server) {
    try {
      await request(server, "/status");
      return true;
    } catch {
      return false;
    }
  },

  async find(server, key) {
    const response = await request(server, at(key), { allow: [404] });
    if (response.status === 404) return null;

    const restream = (await response.json()) as MediaRestream;

    return {
      id: restream.id,
      failoverFileId: restream.failover?.fileId ?? null,
      failoverInputs: restream.failover ? [{ id: restream.failover.id, enabled: restream.failover.enabled }] : [],
      queue: restream.playlist,
      playing: restream.playing,
      outputs: restream.outputs.map(({ id, url, label, enabled }) => ({ id, dst: url, label, enabled })),
    };
  },

  async create(server, key) {
    const response = await request(server, at(key), { method: "PUT" });
    return ((await response.json()) as MediaRestream).id;
  },

  async setFailoverFile(server, key, fileId) {
    await request(server, at(key, "/failover"), { method: "PUT", body: { fileId } });
  },

  async requestPlaylist(server, key, fileId) {
    await request(server, at(key, "/playlist"), { method: "POST", body: { fileId } });
  },

  async setOutput(server, key, { dst, label, previewUrl }, outputId) {
    const body = { url: dst, label, previewUrl: previewUrl || null };

    if (outputId) await request(server, at(key, `/outputs/${outputId}`), { method: "PUT", body });
    else await request(server, at(key, "/outputs"), { method: "POST", body });
  },

  async removeOutput(server, key, outputId) {
    await request(server, at(key, `/outputs/${outputId}`), { method: "DELETE", allow: [404] });
  },

  async setOutputsEnabled(server, key, enabled) {
    await request(server, at(key, "/outputs"), { method: "PUT", body: { enabled } });
  },

  async playFile(server, key, fileId) {
    const response = await request(server, at(key, "/playback"), {
      method: "PUT",
      body: { fileId },
      allow: [404, 422],
    });

    if (response.status === 404) return null;

    return response.ok;
  },

  async disableInput(server, key, inputId) {
    await request(server, at(key, `/inputs/${inputId}`), { method: "PUT", body: { enabled: false } });
  },

  async remove(server, key) {
    await request(server, at(key), { method: "DELETE", allow: [404] });
  },
};
