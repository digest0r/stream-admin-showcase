/** A run's event log (`run_events`): what happened to the server, as notices. */
import { type Notice, noticeText, readNotice, storeNotice } from "../notices";

export async function logEvent(db: D1Database, runId: string, level: "info" | "warn" | "error", item: Notice) {
  await db
    .prepare("INSERT INTO run_events (run_id, level, message, notice) VALUES (?, ?, ?, ?)")
    .bind(runId, level, noticeText(item).slice(0, 2000), storeNotice(item))
    .run();
}

/** The run's latest 200 events, oldest first; with `afterId`, only the events logged after that one. */
export async function listRunEvents(db: D1Database, runId: string, afterId = 0) {
  const result = await db
    .prepare(
      "SELECT id, ts, level, message, notice FROM run_events WHERE run_id = ? AND id > ? ORDER BY id DESC LIMIT 200",
    )
    .bind(runId, afterId)
    .all<{ id: number; ts: string; level: string; message: string; notice: string | null }>();

  return result.results.reverse().map((row) => ({ ...row, notice: readNotice(row.notice) }));
}

/** Every event of the run, oldest first, for the log archive. */
export async function allEvents(db: D1Database, runId: string) {
  const { results } = await db
    .prepare("SELECT ts, level, message FROM run_events WHERE run_id = ? ORDER BY id")
    .bind(runId)
    .all<{ ts: string; level: string; message: string }>();

  return results;
}
