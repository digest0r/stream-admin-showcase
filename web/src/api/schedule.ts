/** The in-app schedule: one optional video per date. */
import type { AutomationDay } from "./automation";
import { at, getJson, send, withQuery } from "./client";

export type PlaylistSource = "sheet" | "database";

export type ScheduleDay = {
  date: string;
  videoId: string | null;
  status: AutomationDay["status"] | null;
  submitted: number;
  enabled: number | null;
};

export type ScheduleView = {
  today: string;
  month: string;
  source: PlaylistSource;
  startTime: string;
  days: ScheduleDay[];
};

export const scheduleApi = {
  schedule: (month: string | null) => getJson<ScheduleView>(withQuery("/api/schedule", "month", month)),
  assignVideo: (date: string, videoId: string | null) => send(at("/api/schedule", date), "PUT", { videoId }),
};
