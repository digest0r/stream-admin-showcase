/** The video library and the in-app schedule: which video streams on which date. */
import type { Video, VideoFields } from "../../../shared/videos";
import { GOOGLE_ID } from "../config";
import { extractDriveId } from "../events/day";
import type { EventStatus } from "../events/stream-event";

type VideoInput = Omit<VideoFields, "note"> & Partial<Pick<VideoFields, "note">>;
type VideoRow = Omit<Video, "hidden"> & { hidden: number };

const VIDEO_FIELDS =
  "id, name, duration_seconds AS durationSeconds, video_link AS videoLink, failover_link AS failoverLink, note, hidden";

const videoFromRow = (row: VideoRow): Video => ({ ...row, hidden: row.hidden === 1 });

export function parseVideo(
  body: Record<string, unknown>,
):
  | { video: VideoInput }
  | { error: "video.invalid_name" | "video.invalid_duration" | "video.invalid_link" | "video.invalid_note" } {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 250) return { error: "video.invalid_name" };

  const durationSeconds = body.durationSeconds ?? null;

  if (
    durationSeconds !== null &&
    (typeof durationSeconds !== "number" || !Number.isSafeInteger(durationSeconds) || durationSeconds <= 0)
  )
    return { error: "video.invalid_duration" };

  const videoLink = driveLink(body.videoLink);
  const failoverLink = driveLink(body.failoverLink);
  if (videoLink === undefined || failoverLink === undefined) return { error: "video.invalid_link" };

  const note = typeof body.note === "string" ? body.note.trim() : body.note;

  if (note != null && (typeof note !== "string" || note.length > 500 || note.includes("\0")))
    return { error: "video.invalid_note" };

  return { video: { name, durationSeconds, videoLink, failoverLink, note: note === "" ? null : note } };
}

export async function listVideos(db: D1Database) {
  const { results } = await db
    .prepare(`SELECT ${VIDEO_FIELDS} FROM videos ORDER BY name COLLATE NOCASE, id`)
    .all<VideoRow>();

  return results.map(videoFromRow);
}

export async function createVideo(db: D1Database, video: VideoInput): Promise<Video> {
  const row = await db
    .prepare(
      `INSERT INTO videos (id, name, duration_seconds, video_link, failover_link, note)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING ${VIDEO_FIELDS}`,
    )
    .bind(
      crypto.randomUUID(),
      video.name,
      video.durationSeconds,
      video.videoLink,
      video.failoverLink,
      video.note ?? null,
    )
    .first<VideoRow>();

  if (!row) throw new Error("Missing inserted video");

  return videoFromRow(row);
}

/** Replaces the video's fields. A note left out is kept; an explicit null clears it. */
export async function updateVideo(db: D1Database, id: string, video: VideoInput) {
  const row = await db
    .prepare(
      `UPDATE videos SET name = ?, duration_seconds = ?, video_link = ?, failover_link = ?,
       note = CASE WHEN ? THEN ? ELSE note END WHERE id = ? RETURNING ${VIDEO_FIELDS}`,
    )
    .bind(
      video.name,
      video.durationSeconds,
      video.videoLink,
      video.failoverLink,
      video.note !== undefined,
      video.note ?? null,
      id,
    )
    .first<VideoRow>();

  return row && videoFromRow(row);
}

export async function setVideoHidden(db: D1Database, id: string, hidden: boolean) {
  const row = await db
    .prepare(`UPDATE videos SET hidden = ? WHERE id = ? RETURNING ${VIDEO_FIELDS}`)
    .bind(hidden ? 1 : 0, id)
    .first<VideoRow>();

  return row && videoFromRow(row);
}

export async function scheduledVideo(db: D1Database, date: string) {
  const row = await db
    .prepare(`SELECT ${VIDEO_FIELDS} FROM videos JOIN schedule_entries ON video_id = id WHERE date = ?`)
    .bind(date)
    .first<VideoRow>();

  return row && videoFromRow(row);
}

export async function assignVideo(db: D1Database, date: string, videoId: string | null): Promise<boolean> {
  if (videoId === null) {
    await db.prepare("DELETE FROM schedule_entries WHERE date = ?").bind(date).run();
    return true;
  }

  const { meta } = await db
    .prepare(
      `INSERT INTO schedule_entries (date, video_id) SELECT ?, id FROM videos WHERE id = ? AND hidden = 0
       ON CONFLICT(profile_id, date) DO UPDATE SET video_id = excluded.video_id`,
    )
    .bind(date, videoId)
    .run();

  return meta.changes > 0;
}

export async function listSchedule(db: D1Database, month: string) {
  const from = `${month}-01`;
  const to = `${month}-31`;

  const { results } = await db
    .prepare(
      `WITH RECURSIVE calendar(date) AS (
         VALUES (?1)
         UNION ALL SELECT date(date, '+1 day') FROM calendar WHERE date(date, '+1 day') <= ?2
       ), submissions AS (
         SELECT date, count(*) AS submitted FROM stream_keys
         WHERE date BETWEEN ?1 AND ?2 AND status IN ('active', 'used', 'purged') GROUP BY date
       ), broadcasts AS (
         SELECT date, CASE WHEN count(*) FILTER (WHERE verified_output_count IS NULL) = 0
                           THEN sum(verified_output_count) END AS enabled
         FROM runs WHERE date BETWEEN ?1 AND ?2 AND (restream_id IS NOT NULL OR verified_output_count IS NOT NULL)
         GROUP BY date
       )
       SELECT calendar.date, schedule_entries.video_id AS videoId, stream_events.status,
              coalesce(submitted, 0) AS submitted, CASE WHEN broadcasts.date IS NULL THEN 0 ELSE enabled END AS enabled
       FROM calendar
       LEFT JOIN schedule_entries USING (date)
       LEFT JOIN stream_events USING (date)
       LEFT JOIN submissions USING (date)
       LEFT JOIN broadcasts USING (date)
       ORDER BY calendar.date`,
    )
    .bind(from, to)
    .all<{
      date: string;
      videoId: string | null;
      status: EventStatus | null;
      submitted: number;
      enabled: number | null;
    }>();

  return results;
}

/** A Drive link or bare file ID as a link; null when empty, undefined when it is neither. */
function driveLink(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;

  if (typeof value !== "string" || value.length > 2000) return undefined;

  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    if (GOOGLE_ID.test(trimmed)) return `https://drive.google.com/open?id=${trimmed}`;

    const url = new URL(trimmed);
    if (url.protocol !== "https:" || url.host !== "drive.google.com" || url.username || url.password) return undefined;

    return GOOGLE_ID.test(extractDriveId(url.href)) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
