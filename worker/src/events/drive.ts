/** Driving a decided day: its due steps, the end-of-video watch and archiving the logs. */

import { reportAlert } from "../alerts";
import type { Config } from "../config";
import type { Bindings } from "../env";
import { createDriveFolder, uploadDriveJson } from "../google";
import { type Notice, notice, type Param } from "../notices";
import { type OpenResult, openRestream, type Restream } from "../restream";
import { allEvents, getRun, logEvent, type RunRow, readRun, teardownRun } from "../runs";
import { markUsed, purgeDate } from "../stream-keys/lifecycle";
import { buildSchedule, MAX_PLAY_ATTEMPTS, type StepId, zonedEpoch } from "./day";
import { failDay } from "./decide";
import type { StreamEvent } from "./stream-event";
import * as streamEvent from "./stream-event";

export type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };

type Open = (runId: string) => Promise<OpenResult>;

/** A cron tick starts every minute; work that is due within this window is awaited inside the tick, so steps fire on time. */
export const TICK_BUDGET_MS = 55_000;

const WATCH_INTERVAL_MS = 10_000;

/** Checks missed in a row before the watch counts as failing; a shorter network blip only delays the end detection. */
const WATCH_ALERT_MISSES = 3;

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Runs the day's due steps, then (while live) watches for the end of the video. Locked so overlapping ticks cannot double-fire. */
export async function driveDay(
  env: Bindings,
  config: Config,
  date: string,
  tickStart: number,
  clock: Clock = realClock,
): Promise<void> {
  const { timeZone } = config.schedule;

  await streamEvent.withLock(env.DB, date, tickStart, async () => {
    // One restream per tick: the 10 s watch passes and the steps reuse it instead of re-reading the run and
    // decrypting the server password each time. Each pass still re-reads the day and the run (one row each), so a
    // teardown or skip from the dashboard is noticed, and a run that is not READY never reaches `open`.
    let cached: Restream | null = null;

    const open = async (runId: string): Promise<OpenResult> => {
      if (cached?.run.id === runId) return { ok: true, restream: cached };

      const opened = await openRestream(env, config, runId);
      if (opened.ok) cached = opened.restream;
      return opened;
    };

    for (let guard = 0; guard < 40; guard++) {
      const day = await streamEvent.getEvent(env.DB, date);
      if (!day || (day.status !== "PLANNED" && day.status !== "RUNNING") || !day.runId || !day.startTime) return;

      const run = await readRun(env, day.runId, config);

      if (!run || run.state === "DONE" || run.state === "FAILED") {
        const outcome = run?.outcomeNotice ?? run?.outcome ?? "missing";
        await failDay(env, day, notice("day.run_ended", { outcome }));
        return;
      }

      const done = new Set(day.doneSteps);
      if (day.playVerified) done.add("play");

      const next = buildSchedule({
        startEpoch: zonedEpoch(date, day.startTime, timeZone),
        rundown: day.rundown ?? config.schedule.rundown,
        playAttempts: day.playAttempts,
        finishedAtEpoch: day.finishedAt ? Date.parse(day.finishedAt) : null,
      }).find((step) => !done.has(step.id));

      const now = clock.now();
      const budgetLeft = tickStart + TICK_BUDGET_MS - now;

      if (streamEvent.isLive(day)) {
        if (budgetLeft <= 0) return;

        // Keep failover in place until playback is verified, then honor its rundown time while watching the video.
        const failoverAt = next?.id === "disable-failover" ? next.at : null;

        if (failoverAt !== null && failoverAt <= now) {
          const result = await runStep(env, config, open, day, run, "disable-failover", clock);
          if (result === "stop") return;

          if (result === "done") await streamEvent.completeStep(env.DB, date, "disable-failover");
        }

        if (await watchEnd(env, open, day, run, clock)) continue;

        const wakeAt = Math.min(now + WATCH_INTERVAL_MS, tickStart + TICK_BUDGET_MS);
        const nextCheck = failoverAt !== null && failoverAt > now ? Math.min(wakeAt, failoverAt) : wakeAt;
        await clock.sleep(Math.max(0, nextCheck - clock.now()));
        continue;
      }

      if (!next) {
        await streamEvent.finish(env.DB, date);
        return;
      }

      if (next.at > now) {
        if (next.at - now > budgetLeft) return; // a later tick will pick it up

        await clock.sleep(next.at - now);
      }

      const result = await runStep(env, config, open, day, run, next.id, clock);
      if (result === "stop") return;

      if (result === "done") await streamEvent.completeStep(env.DB, date, next.id);
      if (clock.now() > tickStart + TICK_BUDGET_MS) return;
    }
  });
}

/** Returns true when the end of the video was just detected (the caller re-plans). */
async function watchEnd(env: Bindings, open: Open, day: StreamEvent, run: RunRow, clock: Clock): Promise<boolean> {
  const checkedAt = clock.now();

  try {
    const opened = await open(run.id);
    const playing = opened.ok ? await opened.restream.isPlaying() : null;

    if (playing === null) {
      await watchMissed(env, day, run, opened.ok ? notice("restream.not_set_up") : opened.notice, checkedAt);
      return false;
    }

    if (day.watchMisses) await watchRecovered(env, day, run);

    if (day.wasPlaying && !playing) {
      await streamEvent.markFinished(env.DB, day.date, clock.now());
      await logEvent(env.DB, run.id, "info", notice("auto.video_finished"));
      return true;
    }

    if (!day.wasPlaying && playing) await streamEvent.markPlaying(env.DB, day.date);
  } catch (error) {
    await watchMissed(env, day, run, (error as Error).message, checkedAt);
  }

  return false;
}

/**
 * A check got no answer. One log line opens a streak of misses; only a streak of WATCH_ALERT_MISSES is an incident.
 * The incident is named by the streak's start, so an outage alerts once and a later one alerts again.
 */
async function watchMissed(env: Bindings, day: StreamEvent, run: RunRow, detail: Param, at: number): Promise<void> {
  const misses = day.watchMisses + 1;
  const since = day.watchMissingSince ?? at;
  await streamEvent.recordWatchMiss(env.DB, day.date, misses, since);

  if (misses === 1) await logEvent(env.DB, run.id, "info", notice("auto.watch_missed", { detail }));

  if (misses === WATCH_ALERT_MISSES)
    await logEvent(env.DB, run.id, "warn", notice("auto.watch_failing", { count: misses, detail }));

  if (misses >= WATCH_ALERT_MISSES)
    await reportAlert(env, `watch:${run.id}:${since}`, notice("alert.watch_failed"), day.date, run.id);
}

async function watchRecovered(env: Bindings, day: StreamEvent, run: RunRow): Promise<void> {
  await streamEvent.clearWatchMisses(env.DB, day.date);

  if (day.watchMisses >= WATCH_ALERT_MISSES)
    await logEvent(env.DB, run.id, "info", notice("auto.watch_recovered", { count: day.watchMisses }));
}

/** "done": mark complete; "retry": leave for the next pass; "stop": end this tick (not ready yet, or the day ended). */
async function runStep(
  env: Bindings,
  config: Config,
  open: Open,
  day: StreamEvent,
  run: RunRow,
  id: StepId,
  clock: Clock,
): Promise<"done" | "retry" | "stop"> {
  const log = (level: "info" | "warn" | "error", text: Notice) =>
    logEvent(env.DB, run.id, level, notice("auto.step", { step: id, text }));

  const alertStep = () =>
    reportAlert(env, `step:${run.id}:${id}`, notice("alert.step_failed", { step: id }), day.date, run.id);

  try {
    if (id === "archive") {
      await archiveLogs(env, config, day, run);
      return "done";
    }

    if (id === "teardown") {
      const result = await teardownRun(env, run.id, notice("teardown.finished"));

      if (!result.ok) {
        await log("error", result.notice);
        return "stop";
      }

      // The run is DONE now, so finish the day in the same step: the next pass would read the ended run as a failure.
      await streamEvent.completeStep(env.DB, day.date, id);

      await streamEvent.finish(env.DB, day.date);
      return "stop";
    }

    if (id === "purge-keys") {
      await log("info", notice("auto.keys_purged", { count: await purgeDate(env.DB, day.date) }));
      return "done";
    }

    if (run.state !== "READY") {
      if (id === "init" || id === "refresh-1") return "stop"; // still installing: retry on the next tick

      await failDay(env, day, notice("day.server_not_ready", { step: id, state: run.state }));
      return "stop";
    }

    const opened = await open(run.id);

    if (!opened.ok) {
      await failDay(env, day, opened.notice);
      return "stop";
    }

    const restream = opened.restream;
    if (day.status === "PLANNED") await streamEvent.start(env.DB, day.date);

    switch (id) {
      case "init":
      case "refresh-1":
      case "refresh-2": {
        const summary = await restream.setup({
          playlistFileId: day.playlistFileId ?? undefined,
          failoverFileId: day.failoverFileId ?? undefined,
        });

        // The last sync before the start freezes the keys the restream took: later edits could not reach it.
        if (id === "refresh-2") await markUsed(env.DB, day.date, summary.acceptedKeyIds);

        const { added, updated, failed, usableKeys } = summary;
        await log(failed ? "warn" : "info", notice("auto.synced", { added, updated, failed }));

        if (failed)
          await reportAlert(
            env,
            `outputs:${run.id}`,
            notice("alert.outputs_failed", { count: failed }),
            day.date,
            run.id,
          );

        if (id === "refresh-2" && !usableKeys)
          await reportAlert(env, `no-keys:${run.id}`, notice("restream.no_keys", { date: day.date }), day.date, run.id);

        return "done";
      }
      case "enable":
        if (!(await restream.setOutputsEnabled(true))) await alertStep();
        return "done";
      case "play":
        return await play(env, day, restream, clock);
      case "disable-failover":
        await restream.disableFailover();
        return "done";
      case "disable-all":
        await restream.setOutputsEnabled(false);
        return "done";
      case "remove-restream":
        await restream.remove();
        return "done";
    }
  } catch (error) {
    await log("error", notice("auto.error", { detail: (error as Error).message }));
    await alertStep();

    // A failed shutdown step must not leave a paid server running: the sequence moves on, and the hard stop is the backstop.
    return ["disable-all", "remove-restream", "purge-keys", "archive"].includes(id) ? "done" : "retry";
  }

  return "retry";
}

/** One verified play attempt. Not playing: "stop", and the schedule places the next attempt PLAY_RETRY_MS later. */
async function play(env: Bindings, day: StreamEvent, restream: Restream, clock: Clock): Promise<"done" | "stop"> {
  const attempt = day.playAttempts + 1;
  const result = await restream.play(day.playlistFileId ?? undefined, clock.sleep);
  await streamEvent.recordPlayAttempt(env.DB, day.date, attempt, result.ok);
  if (result.ok) return "done";

  await logEvent(
    env.DB,
    restream.run.id,
    "warn",
    notice("auto.play_unconfirmed", { attempt, max: MAX_PLAY_ATTEMPTS, cause: result.notice }),
  );

  if (attempt >= MAX_PLAY_ATTEMPTS)
    await failDay(env, { ...day, runId: restream.run.id }, notice("day.play_gave_up", { max: MAX_PLAY_ATTEMPTS }));

  return "stop";
}

/** Copies the run's events and a summary to the Shared Drive logs folder. */
async function archiveLogs(env: Bindings, config: Config, day: StreamEvent, run: RunRow) {
  const folder = config.google.logsFolderId;

  if (!folder) {
    await logEvent(env.DB, run.id, "warn", notice("auto.archive_skipped"));
    return;
  }

  const events = await allEvents(env.DB, run.id);
  const fresh = await getRun(env.DB, run.id);

  const folderId = await createDriveFolder(
    env,
    folder,
    `${day.date}_${new Date().toISOString().slice(11, 16).replace(":", "")}`,
  );

  await uploadDriveJson(env, folderId, "summary.json", {
    date: day.date,
    startTime: day.startTime,
    videoName: day.videoName,
    run: fresh,
    finishedAt: day.finishedAt,
  });

  await uploadDriveJson(env, folderId, "events.json", events);
  await logEvent(env.DB, run.id, "info", notice("auto.archived"));
}
