/**
 * The Today view: everything the Today screen shows in one read, so a poll is one request. It also decides the day
 * when the decision time has passed (so the server appears within one poll) and moves a provisioning run to READY.
 */
import type { TodayExtras, TodayRow } from "../../../shared/today-view";
import { readConfig } from "../config";
import type { Bindings } from "../env";
import { AFTER_END_STEPS } from "../events/day";
import { decide, describeToday } from "../events/engine";
import { canSkip, ENDED, type EventView, listRecentEvents, phaseOf } from "../events/stream-event";
import { openRestream, type Restream } from "../restream";
import { activeRun, checkReady, latestRunOn, listRunEvents } from "../runs";
import { listVideos, scheduledVideo } from "../videos";

type Plan = Awaited<ReturnType<typeof describeToday>>;
export type TodayQuery = { run?: string; after?: number; stream?: boolean };

/** The day's rows in order: the decision, the steps around the start, the end of the video, then the clean-up. */
export function todayRows(plan: Plan, event: EventView | null): TodayRow[] {
  const afterEnd = new Set<string>(AFTER_END_STEPS);
  const rows: TodayRow[] = [{ key: "decide", at: plan.decisionAt, done: !!event }];

  for (const step of plan.steps.filter((entry) => !afterEnd.has(entry.id)))
    rows.push({ key: step.id, at: step.at, done: step.done, ...(step.attempt ? { attempt: step.attempt } : {}) });

  rows.push({ key: "end", at: event?.finishedAt ?? null, done: !!event?.finishedAt });

  for (const id of AFTER_END_STEPS) {
    const step = plan.steps.find((entry) => entry.id === id);
    rows.push({ key: id, at: step?.at ?? null, done: !!step?.done });
  }

  return rows;
}

export async function readTodayView(env: Bindings, query: TodayQuery, nowMs = Date.now()) {
  const config = await readConfig(env.DB);
  const { schedule } = config;

  let [today, days, current] = await Promise.all([
    describeToday(env, nowMs, schedule),
    listRecentEvents(env.DB),
    activeRun(env.DB),
  ]);

  // Past the decision time and not decided yet: decide here instead of waiting up to a minute for the cron tick.
  if (schedule.autoMode && nowMs >= Date.parse(today.decisionAt) && !days.some((day) => day.date === today.date)) {
    await decide(env, config, today.date, nowMs).catch((error) =>
      console.error(`decision from the Today poll failed: ${(error as Error).message}`),
    );

    [today, days, current] = await Promise.all([
      describeToday(env, nowMs, schedule),
      listRecentEvents(env.DB),
      activeRun(env.DB),
    ]);
  }

  const active = current && (await checkReady(env, current, config));
  const lastRun = active ?? (await latestRunOn(env.DB, today.date));

  const incremental =
    !!lastRun && query.run === lastRun.id && Number.isSafeInteger(query.after) && (query.after ?? 0) > 0;

  const events = lastRun ? await listRunEvents(env.DB, lastRun.id, incremental ? query.after : 0) : [];

  let stream: Awaited<ReturnType<Restream["status"]>> | null = null;

  if (active?.state === "READY" && query.stream) {
    const opened = await openRestream(env, config, active.id);
    if (opened.ok) stream = await opened.restream.status().catch(() => null);
  }

  const event = days.find((day) => day.date === today.date) ?? null;

  const extras: TodayExtras = {
    phase: phaseOf(event),
    rows: todayRows(today, event),
    actions: { skip: canSkip(event), startOver: !!event && !active && ENDED.includes(event.status) },
    videoSeconds: event?.videoName ? await videoSeconds(env.DB, today.date, event.videoName) : null,
  };

  return {
    autoMode: schedule.autoMode,
    today,
    days,
    event,
    ...extras,
    active,
    lastRun,
    events,
    eventsMode: incremental ? ("after" as const) : ("full" as const),
    stream,
  };
}

/** The scheduled video's length, else the length of the library video with the event's name (the sheet's video). */
async function videoSeconds(db: D1Database, date: string, name: string): Promise<number | null> {
  const scheduled = await scheduledVideo(db, date);
  if (scheduled?.name === name && scheduled.durationSeconds) return scheduled.durationSeconds;

  const byName = (await listVideos(db)).find((video) => video.name === name);

  return byName?.durationSeconds ?? null;
}
