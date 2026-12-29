/** The playlist sources a stream day can be decided from: the in-app schedule or a Google sheet. */
import type { Config, PlaylistSource } from "../config";
import type { Bindings } from "../env";
import { fetchSheetRows } from "../google";
import { type Notice, notice } from "../notices";
import { scheduledVideo } from "../videos";
import { decideDay } from "./day";

/** What a source says for a date, before the checks every source shares. */
export type SourceAnswer =
  | { kind: "not-configured" }
  | { kind: "no-stream"; reason: Notice }
  | { kind: "failed"; reason: Notice; startTime: string; videoName: string }
  | { kind: "stream"; startTime: string; videoName: string; playlistUrl: string; failoverUrl: string };

export type PlaylistSourceAdapter = {
  /** Throws when the source cannot be read (Google or D1 errors). */
  read(date: string): Promise<SourceAnswer>;
};

export function playlistSource(env: Bindings, config: Config, kind: PlaylistSource): PlaylistSourceAdapter {
  return kind === "database" ? scheduleSource(env, config) : sheetSource(env, config);
}

function scheduleSource(env: Bindings, config: Config): PlaylistSourceAdapter {
  return {
    async read(date) {
      const startTime = config.schedule.startTime;
      const video = await scheduledVideo(env.DB, date);
      if (!video) return { kind: "no-stream", reason: notice("day.no_scheduled_video") };

      const videoName = video.name;
      if (video.hidden) return { kind: "failed", reason: notice("day.hidden_video"), startTime, videoName };

      if (!video.durationSeconds || !video.videoLink || !video.failoverLink)
        return { kind: "failed", reason: notice("day.incomplete_video"), startTime, videoName };

      return { kind: "stream", startTime, videoName, playlistUrl: video.videoLink, failoverUrl: video.failoverLink };
    },
  };
}

function sheetSource(env: Bindings, config: Config): PlaylistSourceAdapter {
  const { playlistSheetId: sheetId, playlistSheetName: sheetName } = config.google;

  return {
    async read(date) {
      if (!sheetId || !sheetName) return { kind: "not-configured" };

      const decision = decideDay(await fetchSheetRows(env, sheetId, sheetName), date, config.schedule.startTime);
      return decision.kind === "no-stream" ? decision : { ...decision, kind: "stream" };
    },
  };
}
