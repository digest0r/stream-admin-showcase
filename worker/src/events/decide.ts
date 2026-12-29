/** Deciding the day: reading the playlist at the decision time, recording the decision and ordering the server. */

import { reportAlert, reportDayFailure } from "../alerts";
import type { Config } from "../config";
import type { Bindings } from "../env";
import { type Notice, notice } from "../notices";
import { countRuns, createRun, logEvent } from "../runs";
import { buildSchedule, extractDriveId, zonedEpoch, zonedParts } from "./day";
import { playlistSource } from "./playlist-source";
import type { Decision, StreamEvent } from "./stream-event";
import * as streamEvent from "./stream-event";

/** Server creation attempts per stream day before the automation gives up (each failed attempt is a FAILED run). */
export const MAX_CREATE_ATTEMPTS = 3;

/**
 * Reads the selected playlist source for the date and turns it into a decision. `null`: the source is not set up yet,
 * so the day stays undecided and can still be saved by finishing the setup.
 */
export async function readDecision(
  env: Bindings,
  config: Config,
  date: string,
  nowMs: number,
): Promise<Decision | null> {
  const answer = await playlistSource(env, config, config.schedule.playlistSource).read(date);
  if (answer.kind === "not-configured") return null;

  if (answer.kind === "no-stream") return { status: "NO_STREAM", reason: answer.reason };

  if (answer.kind === "failed") {
    const { reason, startTime, videoName } = answer;
    return { status: "FAILED", reason, startTime, videoName };
  }

  const { startTime, videoName, playlistUrl, failoverUrl } = answer;
  const failed = (reason: Notice): Decision => ({ status: "FAILED", reason, startTime, videoName });
  if (!failoverUrl) return failed(notice("day.no_failover"));

  let playlistFileId: string;
  let failoverFileId: string;

  try {
    playlistFileId = extractDriveId(playlistUrl);
    failoverFileId = extractDriveId(failoverUrl);
  } catch {
    return failed(notice("day.bad_drive_id"));
  }

  if (nowMs >= zonedEpoch(date, startTime, config.schedule.timeZone)) return failed(notice("day.late_decision"));

  return { status: "PLANNED", startTime, videoName, playlistFileId, failoverFileId };
}

/** Today's plan for the dashboard: when the day is decided and started, and each step with its due time and state. */
export async function describeToday(env: Bindings, nowMs: number, schedule: Config["schedule"]) {
  const { date } = zonedParts(nowMs, schedule.timeZone);
  const day = await streamEvent.getEvent(env.DB, date);
  const startTime = day?.startTime ?? schedule.startTime;
  const startEpoch = zonedEpoch(date, startTime, schedule.timeZone);
  const done = new Set(day?.doneSteps ?? []);
  if (day?.playVerified) done.add("play");
  const playAttempts = day?.playAttempts ?? 0;

  // A verified or ended day shows the last attempt; an active, unverified day shows the next one.
  const showLastAttempt = day?.playVerified || (day && streamEvent.ENDED.includes(day.status));

  const playAttempt = showLastAttempt ? Math.max(1, playAttempts) : playAttempts + 1;

  const steps = buildSchedule({
    startEpoch,
    rundown: day?.rundown ?? schedule.rundown,
    playAttempts: playAttempt - 1,
    finishedAtEpoch: day?.finishedAt ? Date.parse(day.finishedAt) : null,
  }).map((step) => ({
    id: step.id,
    at: new Date(step.at).toISOString(),
    done: done.has(step.id),
    ...(step.id === "play" ? { attempt: playAttempt } : {}),
  }));

  return {
    date,
    timeZone: schedule.timeZone,
    decisionAt: new Date(zonedEpoch(date, schedule.decisionTime, schedule.timeZone)).toISOString(),
    startAt: new Date(startEpoch).toISOString(),
    playAttempts,
    steps,
  };
}

/**
 * At the decision time: read the schedule once, record the day, and start the server. A failed server creation is
 * retried on the next ticks, up to MAX_CREATE_ATTEMPTS runs and never past the start time. `early` (the dashboard's
 * "decide now") decides before the decision time instead of waiting for it.
 */
export async function decide(
  env: Bindings,
  config: Config,
  date: string,
  nowMs: number,
  options: { early?: boolean } = {},
): Promise<void> {
  const { schedule } = config;
  let day = await streamEvent.getEvent(env.DB, date);

  if (!day) {
    if (!options.early && nowMs < zonedEpoch(date, schedule.decisionTime, schedule.timeZone)) return;

    const decision = await readDecision(env, config, date, nowMs).catch(async (error) => {
      await reportAlert(env, `schedule:${date}`, notice("alert.schedule_failed"), date);
      throw error;
    });

    if (!decision) {
      console.error("Playlist sheet ID and tab name are not set");
      await reportAlert(env, `schedule:${date}`, notice("http.no_sheet"), date);
      return;
    }

    // The event keeps its own copy of the rundown: a later settings change does not move a planned stream.
    await streamEvent.recordDecision(env.DB, date, decision, schedule.playlistSource, schedule.rundown);

    day = await streamEvent.getEvent(env.DB, date);

    if (day?.status === "FAILED" && decision.status === "FAILED")
      await reportAlert(env, `day-failed:${day.decidedAt}:${date}`, decision.reason, date);
  }

  if (day?.status !== "PLANNED" || day.runId || !day.startTime) return;

  // The cron tick and a Today poll can both get here; the day's lock lets only one of them order the server.
  await streamEvent
    .withLock(env.DB, date, nowMs, () => createDayRun(env, config, date, nowMs))
    .catch(async (error) => {
      await reportAlert(env, `tick:${date}`, notice("alert.tick_failed"), date);
      throw error;
    });
}

/** Fails the day and says why in the run's events. */
export async function failDay(env: Bindings, day: StreamEvent, reason: Notice) {
  if (!(await streamEvent.fail(env.DB, day.date, reason))) return;

  if (day.runId) await logEvent(env.DB, day.runId, "error", reason);
  await reportDayFailure(env, `day-failed:${day.decidedAt}:${day.date}`, reason, day.date, day.runId);
}

async function createDayRun(env: Bindings, config: Config, date: string, nowMs: number): Promise<void> {
  const { schedule } = config;
  const day = await streamEvent.getEvent(env.DB, date);
  if (day?.status !== "PLANNED" || day.runId || !day.startTime) return;

  // The note left by the last failed attempt, if any, says why.
  const cause = day.reasonNotice ?? day.reason ?? "";

  if (nowMs >= zonedEpoch(date, day.startTime, schedule.timeZone)) {
    await failDay(env, day, notice("day.missed_start", { cause }));
    return;
  }

  // Runs from before a "start today over" belong to an earlier attempt at the day and do not count.
  if ((await countRuns(env.DB, date, "automation", day.decidedAt)) >= MAX_CREATE_ATTEMPTS) {
    await failDay(env, day, notice("day.create_gave_up", { max: MAX_CREATE_ATTEMPTS, cause }));
    return;
  }

  const created = await createRun(env, config, date, {}, "automation");

  if (created.ok) {
    await streamEvent.attachRun(env.DB, date, created.run.id);
    await logEvent(env.DB, created.run.id, "info", notice("auto.day_started", { date, time: day.startTime }));
  } else {
    await streamEvent.noteReason(env.DB, date, notice("day.not_created_yet", { cause: created.notice }));

    await reportAlert(
      env,
      `create:${day.decidedAt}:${date}`,
      notice("alert.create_failed", { code: created.notice.code }),
      date,
    );
  }
}
