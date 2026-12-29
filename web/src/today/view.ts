import type { AutomationDay, Run as RunInfo, StepId, StreamStatus, TodayView } from "../api";
import { say } from "../api";
import { t } from "../i18n";
import { type Actions, clock } from "../ui";

/** Starts an action, flashes `done` when it succeeds and reloads the screen. */
export type Run = Actions["run"];

export type Row = { key: string; time: string; at: number | null; label: string; detail?: string; done: boolean };

/** How far the playing video is: played, full length (when known), what is left and when it should end. */
export type VideoProgress = { elapsed: number; total: number | null; left: number | null; endsAt: number | null };

export type Headline = { title: string; note?: string; target?: { at: number; label: string }; live?: boolean };

const STEP_LABELS: Record<StepId, string> = t.today.steps;
const T = t.today;

/** Poll every 10 s while something moves, every minute otherwise. */
export const FAST_POLL_MS = 10_000;

const SLOW_POLL_MS = 60_000;

/** How long before a due step the screen switches to the fast poll. */
const SOON_MS = 15 * 60_000;

/** Fast while a server exists or a step is due within SOON_MS (or overdue), slow otherwise. */
export function pollEvery(data: TodayView, active: RunInfo | null, now: number): number {
  if (active) return FAST_POLL_MS;

  const day = data.event;
  if (data.phase === "ended" || data.phase === "stopped") return SLOW_POLL_MS;

  if (day?.status === "RUNNING") return FAST_POLL_MS;

  if (!data.autoMode) return SLOW_POLL_MS;

  const due = day
    ? data.today.steps.filter((step) => !step.done).map((step) => Date.parse(step.at))
    : [Date.parse(data.today.decisionAt)];

  return due.some((at) => at - now <= SOON_MS) ? FAST_POLL_MS : SLOW_POLL_MS;
}

/** Words the Worker's rows (`data.rows`, already in order) for the screen. */
export function dayRows(data: TodayView): Row[] {
  const at = (iso: string) => clock(iso, data.today.timeZone, true);
  const ms = (iso: string | null) => (iso ? Date.parse(iso) : null);

  return data.rows.map((row) => {
    if (row.key === "decide")
      return {
        key: row.key,
        time: row.at ? at(row.at) : "",
        at: ms(row.at),
        label: T.decide,
        detail: T.decideDetail,
        done: row.done,
      };

    if (row.key === "end")
      return {
        key: row.key,
        time: row.at ? at(row.at) : "··:··:··",
        at: ms(row.at),
        label: T.videoEnds,
        detail: row.done ? undefined : T.videoEndsDetail,
        done: row.done,
      };

    const detail = row.attempt && row.attempt > 1 ? T.attempt(row.attempt) : undefined;
    const label = STEP_LABELS[row.key as StepId] ?? row.key;
    return { key: row.key, time: row.at ? at(row.at) : "", at: ms(row.at), label, detail, done: row.done };
  });
}

export function headline(data: TodayView, day: AutomationDay | undefined, now: number): Headline {
  const { today: plan } = data;
  const start = Date.parse(plan.startAt);
  const startClock = clock(plan.startAt, plan.timeZone);

  if (!day) {
    if (!data.autoMode) return { title: T.autoOff, note: T.autoOffNote };

    const decision = Date.parse(plan.decisionAt);
    if (now >= decision) return { title: T.decidingNow, note: T.decidingNowNote };

    return {
      title: T.decidingAt(clock(plan.decisionAt, plan.timeZone)),
      note: T.decidingNote(startClock),
      target: { at: decision, label: T.toDecision },
    };
  }

  const video = day.videoName ?? undefined;

  switch (day.status) {
    case "NO_STREAM":
      return { title: T.noStream, note: say(day.reason, day.reasonNotice) ?? undefined };
    case "SKIPPED":
      return { title: T.skipped, note: T.skippedNote };
    case "FAILED":
      return { title: T.failed, note: say(day.reason, day.reasonNotice) ?? undefined };
    case "DONE":
      return {
        title: T.done,
        note: day.finishedAt ? T.endedAt(video, clock(day.finishedAt, plan.timeZone)) : video,
      };
    case "RUNNING":
      if (day.finishedAt)
        return { title: T.videoFinished, note: T.endedAt(video, clock(day.finishedAt, plan.timeZone)) };

      if (data.phase === "live")
        return { title: T.onAir, note: video, target: { at: start, label: T.sinceStart }, live: true };

      return { title: T.startsAt(startClock), note: video, target: { at: start, label: T.toStart } };
    default:
      return { title: T.startsAt(startClock), note: video, target: { at: start, label: T.toStart } };
  }
}

/** The playing video's progress, or null when nothing plays (or the restream is not asked yet). */
export function videoProgress(data: TodayView, stream: StreamStatus | null, now: number): VideoProgress | null {
  // The status poll can still report playback after the event has moved on to cleanup.
  if (data.phase !== "live" || !data.active || data.active.id !== data.event?.runId) return null;

  const startedAt = stream?.playing ? data.rows.find((row) => row.key === "play" && row.done)?.at : null;
  if (!startedAt) return null;

  const total = data.videoSeconds ? data.videoSeconds * 1000 : null;
  const elapsed = Math.max(0, now - Date.parse(startedAt));
  const endsAt = total ? Date.parse(startedAt) + total : null;

  return { elapsed, total, left: endsAt ? Math.max(0, endsAt - now) : null, endsAt };
}
