/** The video library. */
import type { Video, VideoFields } from "../../../shared/videos";
import { at, getJson, sendJson } from "./client";

export type { Video, VideoFields } from "../../../shared/videos";

export const videosApi = {
  videos: () => getJson<{ videos: Video[] }>("/api/videos"),
  saveVideo: (fields: VideoFields, id?: string) =>
    sendJson<{ video: Video }>(id ? at("/api/videos", id) : "/api/videos", id ? "PUT" : "POST", fields),
  setVideoHidden: (id: string, hidden: boolean) =>
    sendJson<{ video: Video }>(at("/api/videos", id), "PATCH", { hidden }),
};
