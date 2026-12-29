/** The automation: today's stream event, its plan, and what a person can do to it. */
import type { TodayExtras } from "../../../shared/today-view";
import type { Notice } from "../i18n";
import { getJson, send, sendJson } from "./client";
import type { Run, RunEvent, StreamStatus } from "./runs";

export type AutomationDay = {
  date: string;
  status: "NO_STREAM" | "PLANNED" | "RUNNING" | "DONE" | "FAILED" | "SKIPPED";
  reason: string | null;
  reasonNotice: Notice | null;
  startTime: string | null;
  videoName: string | null;
  runId: string | null;
  playVerified: boolean;
  finishedAt: string | null;
};

export type StepId =
  | "init"
  | "refresh-1"
  | "refresh-2"
  | "enable"
  | "play"
  | "disable-failover"
  | "disable-all"
  | "remove-restream"
  | "purge-keys"
  | "archive"
  | "teardown";

/** Today's plan: times are ISO instants, `timeZone` is the configured one to show them in. */
export type TodayPlan = {
  date: string;
  timeZone: string;
  decisionAt: string;
  startAt: string;
  playAttempts: number;
  steps: { id: StepId; at: string; done: boolean; attempt?: number }[];
};

export type Automation = { autoMode: boolean; today: TodayPlan; days: AutomationDay[] };

/** What a fresh read of the playlist says about today, without deciding it. */
export type PlaylistCheck =
  | { status: "NO_STREAM"; reason: Notice }
  | { status: "PLANNED"; startTime: string; videoName: string }
  | { status: "FAILED"; startTime: string; videoName: string; reason: Notice };

/** One poll of the Today screen. `eventsMode` "after" means `events` only holds the ones newer than the asked id. */
export type TodayView = Automation &
  TodayExtras & {
    /** Today's stream event, or null before it is decided. */
    event: AutomationDay | null;
    active: Run | null;
    lastRun: Run | null;
    events: RunEvent[];
    eventsMode: "full" | "after";
    stream: StreamStatus | null;
  };

/** What the Today poll asks for: the run log after an event id, and the restream status. */
export type TodayQuery = { run?: string; after?: number; stream?: boolean };

export const automationApi = {
  today: (query: TodayQuery) => getJson<TodayView>(`/api/today${todaySearch(query)}`),
  automation: () => getJson<Automation>("/api/automation"),
  skipToday: () => send("/api/automation/skip-today", "POST", {}),
  checkToday: () => sendJson<PlaylistCheck>("/api/automation/check-today", "POST"),
  decideNow: () => send("/api/automation/decide-now", "POST", {}),
  resetToday: () => send("/api/automation/reset-today", "POST", {}),
};

function todaySearch(query: TodayQuery) {
  const params = new URLSearchParams();

  if (query.run && query.after) {
    params.set("run", query.run);
    params.set("after", String(query.after));
  }

  if (query.stream) params.set("stream", "1");

  return params.size ? `?${params}` : "";
}
