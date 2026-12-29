/**
 * The stream event: one occurrence of a stream profile on a date in its time zone (table `stream_events`, keyed by
 * profile and date; every event belongs to the profile `default` until there is a second one).
 * This module is the only code that writes that table; allowed status changes are listed in TRANSITIONS.
 */

import type { EventPhase } from "../../../shared/today-view";
import type { PlaylistSource } from "../config";
import { type Notice, noticeText, readNotice, storeNotice } from "../notices";
import type { Rundown, StepId } from "./day";

export type EventStatus = "NO_STREAM" | "PLANNED" | "RUNNING" | "DONE" | "FAILED" | "SKIPPED";

export type StreamEvent = {
  date: string;
  status: EventStatus;
  reason: string | null;
  reasonNotice: Notice | null;
  startTime: string | null;
  videoName: string | null;
  playlistFileId: string | null;
  failoverFileId: string | null;
  playlistSource: PlaylistSource;
  /** The event's own copy of the rundown, taken when it was decided; null for events decided before copies existed. */
  rundown: Rundown | null;
  runId: string | null;
  doneSteps: StepId[];
  playAttempts: number;
  playVerified: boolean;
  wasPlaying: boolean;
  /** Checks of the live video missed in a row, and when that streak began (epoch ms). */
  watchMisses: number;
  watchMissingSince: number | null;
  finishedAt: string | null;
  decidedAt: string;
};

/** What the dashboard sees. */
export type EventView = Pick<
  StreamEvent,
  "date" | "status" | "reason" | "reasonNotice" | "startTime" | "videoName" | "runId" | "playVerified" | "finishedAt"
>;

/** The outcome of reading the selected schedule source at the decision time. */
export type Decision =
  | { status: "NO_STREAM"; reason: Notice }
  | { status: "FAILED"; reason: Notice; startTime: string; videoName: string }
  | { status: "PLANNED"; startTime: string; videoName: string; playlistFileId: string; failoverFileId: string };

type Row = {
  date: string;
  status: EventStatus;
  reason: string | null;
  reason_notice: string | null;
  start_time: string | null;
  video_name: string | null;
  playlist_file_id: string | null;
  failover_file_id: string | null;
  playlist_source: PlaylistSource;
  rundown: string | null;
  run_id: string | null;
  done_steps: string;
  play_attempts: number;
  play_verified: number;
  was_playing: number;
  watch_misses: number;
  watch_missing_since: number | null;
  finished_at: string | null;
  decided_at: string;
};

/** Target status → statuses it may be reached from. A day is created by `recordDecision` or `skipEvent`. */
const TRANSITIONS: Record<"RUNNING" | "DONE" | "FAILED" | "SKIPPED", EventStatus[]> = {
  RUNNING: ["PLANNED"],
  DONE: ["PLANNED", "RUNNING"],
  FAILED: ["PLANNED", "RUNNING"],
  SKIPPED: ["PLANNED"],
};

const ACTIVE: EventStatus[] = ["PLANNED", "RUNNING"];
const LOCK_MS = 90_000;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const placeholders = (values: unknown[]) => values.map(() => "?").join(", ");

/** A note shown with the day while it waits (for example why the server is not created yet). */
export const noteReason = (db: D1Database, date: string, reason: Notice) => update(db, date, reasonColumns(reason));

export const start = (db: D1Database, date: string) => transition(db, date, "RUNNING");
export const finish = (db: D1Database, date: string) => transition(db, date, "DONE");

/** Statuses after which nothing more happens on the day by itself. */
export const ENDED: EventStatus[] = ["NO_STREAM", "DONE", "FAILED", "SKIPPED"];

/** Skipping is allowed until a server has been ordered for the event. */
export const canSkip = (event: EventView | null) => !event || (event.status === "PLANNED" && !event.runId);

export const markPlaying = (db: D1Database, date: string) => update(db, date, { was_playing: 1 });

export const recordWatchMiss = (db: D1Database, date: string, misses: number, since: number) =>
  update(db, date, { watch_misses: misses, watch_missing_since: since });

export const clearWatchMisses = (db: D1Database, date: string) =>
  update(db, date, { watch_misses: 0, watch_missing_since: null });

export async function getEvent(db: D1Database, date: string): Promise<StreamEvent | null> {
  const row = await db.prepare("SELECT * FROM stream_events WHERE date = ?").bind(date).first<Row>();
  return row ? fromRow(row) : null;
}

export async function listRecentEvents(db: D1Database, limit = 14): Promise<EventView[]> {
  const { results } = await db.prepare("SELECT * FROM stream_events ORDER BY date DESC LIMIT ?").bind(limit).all<Row>();
  return results.map(toDayView);
}

export async function listEventsInMonth(db: D1Database, month: string): Promise<EventView[]> {
  const { results } = await db
    .prepare("SELECT * FROM stream_events WHERE date BETWEEN ? AND ? ORDER BY date DESC")
    .bind(`${month}-01`, `${month}-31`)
    .all<Row>();

  return results.map(toDayView);
}

/** Records the decision once; a day that already exists is left as it is. */
export async function recordDecision(
  db: D1Database,
  date: string,
  decision: Decision,
  source: PlaylistSource = "database",
  rundown: Rundown | null = null,
): Promise<void> {
  const columns: Record<string, string | null> = {
    date,
    status: decision.status,
    playlist_source: source,
    rundown: rundown && JSON.stringify(rundown),
  };

  if (decision.status !== "PLANNED") Object.assign(columns, reasonColumns(decision.reason));

  if (decision.status !== "NO_STREAM")
    Object.assign(columns, { start_time: decision.startTime, video_name: decision.videoName });

  if (decision.status === "PLANNED")
    Object.assign(columns, { playlist_file_id: decision.playlistFileId, failover_file_id: decision.failoverFileId });

  const values = Object.values(columns);

  await db
    .prepare(
      `INSERT OR IGNORE INTO stream_events (${Object.keys(columns).join(", ")}) VALUES (${placeholders(values)})`,
    )
    .bind(...values)
    .run();
}

/** Links the planned day to its server run. One run per day: a day that has one keeps it. */
export async function attachRun(db: D1Database, date: string, runId: string): Promise<void> {
  await db
    .prepare(
      `UPDATE stream_events SET run_id = ?, reason = NULL, reason_notice = NULL, updated_at = ${NOW} WHERE date = ? AND status = 'PLANNED' AND run_id IS NULL`,
    )
    .bind(runId, date)
    .run();
}

export const fail = (db: D1Database, date: string, reason: Notice) =>
  transition(db, date, "FAILED", reasonColumns(reason));

/** Skip by an admin: a planned day without a server run, or a day not decided yet. */
export async function skipEvent(db: D1Database, date: string): Promise<boolean> {
  if (await transition(db, date, "SKIPPED", {}, " AND run_id IS NULL")) return true;

  const result = await db
    .prepare("INSERT OR IGNORE INTO stream_events (date, status, reason, reason_notice) VALUES (?, 'SKIPPED', ?, ?)")
    .bind(date, ...Object.values(reasonColumns({ code: "day.skipped" })))
    .run();

  return result.meta.changes > 0;
}

/** On air: playback was verified and the end of the video has not been seen yet. */
export const isLive = (event: Pick<StreamEvent, "status" | "playVerified" | "finishedAt">) =>
  event.status === "RUNNING" && event.playVerified && !event.finishedAt;

/** Where the event stands, for screens; `null` is a date the automation has not decided yet. */
export function phaseOf(event: EventView | null): EventPhase {
  if (!event) return "undecided";

  if (event.status === "DONE") return "ended";

  if (ENDED.includes(event.status)) return "stopped";

  return isLive(event) ? "live" : "planned";
}

/**
 * Forgets an ended day so the automation decides it again at the next tick (or at the decision time, if that is still
 * ahead). For testing and for a second go after a failure; the caller makes sure no server run is active.
 */
export async function resetEvent(db: D1Database, date: string): Promise<boolean> {
  const result = await db
    .prepare(`DELETE FROM stream_events WHERE date = ? AND status IN (${placeholders(ENDED)})`)
    .bind(date, ...ENDED)
    .run();

  return result.meta.changes > 0;
}

/** Marks a step done. Idempotent. */
export async function completeStep(db: D1Database, date: string, step: StepId): Promise<void> {
  await db
    .prepare(
      `UPDATE stream_events SET done_steps = json_insert(done_steps, '$[#]', ?1), updated_at = ${NOW}
       WHERE date = ?2 AND NOT EXISTS (SELECT 1 FROM json_each(done_steps) WHERE value = ?1)`,
    )
    .bind(step, date)
    .run();
}

export const recordPlayAttempt = (db: D1Database, date: string, attempt: number, verified: boolean) =>
  update(
    db,
    date,
    verified ? { play_attempts: attempt, play_verified: 1, was_playing: 1 } : { play_attempts: attempt },
  );

/** The playlist video ended: the shutdown steps are scheduled from `at`. */
export const markFinished = (db: D1Database, date: string, at: number) =>
  update(db, date, { finished_at: new Date(at).toISOString(), was_playing: 0 });

/**
 * Runs `work` while holding the day's lock, so overlapping cron ticks cannot fire a step twice.
 * Returns false without running it when the day is not active or another tick holds the lock.
 */
export async function withLock(db: D1Database, date: string, now: number, work: () => Promise<void>): Promise<boolean> {
  const locked = await db
    .prepare(
      `UPDATE stream_events SET lock_until = ? WHERE date = ? AND status IN (${placeholders(ACTIVE)}) AND (lock_until IS NULL OR lock_until < ?)`,
    )
    .bind(now + LOCK_MS, date, ...ACTIVE, now)
    .run();

  if (!locked.meta.changes) return false;

  try {
    await work();
  } finally {
    await db.prepare("UPDATE stream_events SET lock_until = NULL WHERE date = ?").bind(date).run();
  }

  return true;
}

const fromRow = (row: Row): StreamEvent => ({
  date: row.date,
  status: row.status,
  reason: row.reason,
  reasonNotice: readNotice(row.reason_notice),
  startTime: row.start_time,
  videoName: row.video_name,
  playlistFileId: row.playlist_file_id,
  failoverFileId: row.failover_file_id,
  playlistSource: row.playlist_source,
  rundown: row.rundown ? (JSON.parse(row.rundown) as Rundown) : null,
  runId: row.run_id,
  doneSteps: JSON.parse(row.done_steps) as StepId[],
  playAttempts: row.play_attempts,
  playVerified: !!row.play_verified,
  wasPlaying: !!row.was_playing,
  watchMisses: row.watch_misses,
  watchMissingSince: row.watch_missing_since,
  finishedAt: row.finished_at,
  decidedAt: row.decided_at,
});

const reasonColumns = (reason: Notice) => ({
  reason: noticeText(reason).slice(0, 500),
  reason_notice: storeNotice(reason),
});

function toDayView(row: Row): EventView {
  const { date, status, reason, reasonNotice, startTime, videoName, runId, playVerified, finishedAt } = fromRow(row);
  return { date, status, reason, reasonNotice, startTime, videoName, runId, playVerified, finishedAt };
}

/** Moves the day to `to` when its current status allows it. Returns false when it did not. */
async function transition(
  db: D1Database,
  date: string,
  to: keyof typeof TRANSITIONS,
  set: Record<string, unknown> = {},
  extraWhere = "",
): Promise<boolean> {
  const from = TRANSITIONS[to];
  const assignments = Object.keys(set).map((column) => `, ${column} = ?`);

  const result = await db
    .prepare(
      `UPDATE stream_events SET status = ?${assignments.join("")}, updated_at = ${NOW} WHERE date = ? AND status IN (${placeholders(from)})${extraWhere}`,
    )
    .bind(to, ...Object.values(set), date, ...from)
    .run();

  return result.meta.changes > 0;
}

async function update(db: D1Database, date: string, set: Record<string, unknown>): Promise<void> {
  const assignments = Object.keys(set).map((column) => `${column} = ?`);

  await db
    .prepare(`UPDATE stream_events SET ${assignments.join(", ")}, updated_at = ${NOW} WHERE date = ?`)
    .bind(...Object.values(set), date)
    .run();
}
