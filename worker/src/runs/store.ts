/** The `runs` table: reading and recording runs. Only `runs/` writes it. */
import { type Notice, readNotice } from "../notices";

export type RunRow = {
  id: string;
  date: string;
  state: "PROVISIONING" | "READY" | "TEARDOWN" | "DONE" | "FAILED";
  serverId: string | null;
  serverType: string | null;
  location: string | null;
  serverIp: string | null;
  hourlyPrice: number | null;
  createdAt: string;
  readyAt: string | null;
  endedAt: string | null;
  deletedAt: string | null;
  expiresAt: string | null;
  restreamId: string | null;
  outcome: string | null;
  outcomeNotice: Notice | null;
};

export type DbRun = {
  id: string;
  date: string;
  state: RunRow["state"];
  server_id: string | null;
  server_type: string | null;
  location: string | null;
  server_ip: string | null;
  hourly_price: number | null;
  created_at: string;
  ready_at: string | null;
  ended_at: string | null;
  deleted_at: string | null;
  expires_at: string | null;
  restream_id: string | null;
  outcome: string | null;
  outcome_notice: string | null;
};

export const COLUMNS =
  "id, date, state, server_id, server_type, location, server_ip, hourly_price, created_at, ready_at, ended_at, deleted_at, expires_at, restream_id, outcome, outcome_notice";

/** Runs for the date by `createdBy`, optionally only those created at or after `since` (an ISO instant). */
export async function countRuns(db: D1Database, date: string, createdBy: string, since = ""): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM runs WHERE date = ? AND created_by = ? AND created_at >= ?")
    .bind(date, createdBy, since)
    .first<{ n: number }>();

  return row?.n ?? 0;
}

export async function getRun(db: D1Database, id: string): Promise<RunRow | null> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM runs WHERE id = ?`).bind(id).first<DbRun>();
  return row ? toRun(row) : null;
}

export async function activeRun(db: D1Database): Promise<RunRow | null> {
  const row = await db
    // At most one run is unfinished (runs_one_active), so no ORDER BY: the query then reads that partial index only.
    .prepare(`SELECT ${COLUMNS} FROM runs WHERE state NOT IN ('DONE', 'FAILED') LIMIT 1`)
    .first<DbRun>();

  return row ? toRun(row) : null;
}

/** The most recent run created for a date, if any. */
export async function latestRunOn(db: D1Database, date: string): Promise<RunRow | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM runs WHERE date = ? ORDER BY created_at DESC LIMIT 1`)
    .bind(date)
    .first<DbRun>();

  return row ? toRun(row) : null;
}

export async function listRuns(db: D1Database, limit = 20): Promise<RunRow[]> {
  const result = await db
    .prepare(`SELECT ${COLUMNS} FROM runs ORDER BY created_at DESC LIMIT ?`)
    .bind(limit)
    .all<DbRun>();

  return result.results.map(toRun);
}

export async function listRunsInMonth(db: D1Database, month: string): Promise<RunRow[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM runs WHERE date BETWEEN ? AND ? ORDER BY created_at DESC`)
    .bind(`${month}-01`, `${month}-31`)
    .all<DbRun>();

  return results.map(toRun);
}

/** Remembers the restream the run's server holds. */
export async function recordRestreamId(db: D1Database, runId: string, restreamId: string): Promise<void> {
  await db.prepare("UPDATE runs SET restream_id = ? WHERE id = ?").bind(restreamId, runId).run();
}

/** Remembers the most outputs seen enabled while the file played; the schedule and history show it. */
export async function recordVerifiedOutputs(db: D1Database, runId: string, count: number): Promise<void> {
  await db
    .prepare("UPDATE runs SET verified_output_count = max(coalesce(verified_output_count, 0), ?) WHERE id = ?")
    .bind(count, runId)
    .run();
}

export const toRun = (row: DbRun): RunRow => ({
  id: row.id,
  date: row.date,
  state: row.state,
  serverId: row.server_id,
  serverType: row.server_type,
  location: row.location,
  serverIp: row.server_ip,
  hourlyPrice: row.hourly_price,
  createdAt: row.created_at,
  readyAt: row.ready_at,
  endedAt: row.ended_at,
  deletedAt: row.deleted_at,
  expiresAt: row.expires_at,
  restreamId: row.restream_id,
  outcome: row.outcome,
  outcomeNotice: readNotice(row.outcome_notice),
});
