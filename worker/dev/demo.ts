import { readConfig, writeSecret, writeSetting } from "../src/config";
import { encryptionKey } from "../src/crypto";
import type { Bindings } from "../src/env";
import { type Rundown, zonedEpoch, zonedParts } from "../src/events/day";
import { insertKey } from "../src/stream-keys/store";
import { assignVideo, scheduledVideo } from "../src/videos";

const library = [
  ["harbour", "Morning at the Harbour", 3120],
  ["glass", "How Glass Is Made", 2640],
  ["trails", "Mountain Trails in Autumn", 3510],
  ["night-train", "The Night Train North", 2280],
] as const;

const destinations = [
  ["alpha", "Main channel", "form"],
  ["beta", "Studio Two", "admin"],
  ["custom", "Partner site", "form"],
  ["alpha", "Backup channel", "admin"],
] as const;

const minute = 60_000;

/** The simulator's settings: any password and token work, as long as the Worker sends them. */
const SIMULATOR_SECRETS = {
  "hetzner.api_token": "simulated-hetzner-token",
  "cloudflare.tunnel_token": "simulated-tunnel-token",
  "media.password": "simulated-media-password",
};

const SIMULATOR_SETTINGS = {
  "media.url": "http://localhost:9000",
  "hetzner.locations": ["nbg1", "fsn1"],
};

/** From the decision to the start: enough for the simulated server to boot and for every step to be seen. */
const LIVE_LEAD_MINUTES = 4;

/** The default steps squeezed into those minutes, in seconds from the start. */
const LIVE_RUNDOWN: Rundown = {
  init: -120,
  "refresh-1": -75,
  "refresh-2": -45,
  enable: -15,
  play: 5,
  "disable-failover": 12,
};

/** Local fixtures only. Stable IDs preserve edits and let yesterday's upcoming keys become today's. */
export async function seedDemo(env: Bindings, now = Date.now()) {
  await encryptionKey(env.MASTER_KEY);
  const { schedule } = await readConfig(env.DB);
  const { timeZone } = schedule;
  const today = zonedParts(now, timeZone).date;
  const day = Date.parse(today) / 86_400_000;
  const dateAt = (offset: number) => new Date((day + offset) * 86_400_000).toISOString().slice(0, 10);

  let keysAdded = 0;
  let scheduled = 0;
  let videosAdded = 0;
  let historyAdded = 0;

  for (const offset of [-2, -1, 0, 1, 2]) {
    const date = dateAt(offset);
    const [slug, name, seconds] = library[(day + offset) % library.length]!;
    const id = `demo-video-${slug}`;
    const link = (kind: string) => `https://drive.google.com/file/d/${id}-${kind}/view`;

    const [video, entry] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO videos (id, name, duration_seconds, video_link, failover_link)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`).bind(id, name, seconds, link("film"), link("loop")),
      env.DB.prepare(`INSERT INTO schedule_entries (date, video_id)
        SELECT ?, id FROM videos WHERE id = ? AND hidden = 0 ON CONFLICT(profile_id, date) DO NOTHING`).bind(date, id),
    ]);

    videosAdded += video!.meta.changes;
    scheduled += entry!.meta.changes;

    if (offset >= 0) keysAdded += await seedKeys(env, date, now, offset);
    else if (await seedHistory(env.DB, date, timeZone)) historyAdded++;
  }

  return { today, timeZone, keysAdded, videosAdded, scheduled, historyAdded };
}

/** Points the Worker at the local simulator; the Setup screen then shows every integration as connected. */
export async function connectSimulator(env: Bindings) {
  for (const [name, value] of Object.entries(SIMULATOR_SECRETS)) await writeSecret(env, name, value, "dev-seed");
  for (const [key, value] of Object.entries(SIMULATOR_SETTINGS)) await writeSetting(env.DB, key, value);
}

/**
 * A stream day that starts in a few minutes: a two-minute video, a start time just ahead, automation on. An earlier
 * live demo of the same day is forgotten, so it can be run again and again.
 */
export async function startLiveDemo(env: Bindings, now = Date.now()) {
  const { timeZone } = (await readConfig(env.DB)).schedule;
  const today = zonedParts(now, timeZone).date;
  const start = zonedParts(now + LIVE_LEAD_MINUTES * minute, timeZone);
  if (start.date !== today) throw new Error("It is almost midnight in the stream's time zone: try again after it.");

  const clock = (parts: { hour: number; minute: number }) =>
    [parts.hour, parts.minute].map((part) => String(part).padStart(2, "0")).join(":");

  await env.DB.batch([
    env.DB.prepare("DELETE FROM stream_events WHERE date = ?").bind(today),
    env.DB.prepare(`INSERT INTO videos (id, name, duration_seconds, video_link, failover_link)
      VALUES ('demo-video-live', 'Two-Minute Test Clip', 120, ?1, ?1) ON CONFLICT(id) DO NOTHING`).bind(
      "https://drive.google.com/file/d/demo-video-live/view",
    ),
  ]);

  await assignVideo(env.DB, today, "demo-video-live");
  await writeSetting(env.DB, "stream.decision_time", clock(zonedParts(now, timeZone)));
  await writeSetting(env.DB, "stream.start_time", clock(start));
  await writeSetting(env.DB, "stream.rundown", LIVE_RUNDOWN);
  await writeSetting(env.DB, "stream.auto_mode", "true");
  return { startsAt: clock(start), timeZone };
}

async function seedKeys(env: Bindings, date: string, now: number, offset: number) {
  let added = 0;
  const count = [4, 2, 1][offset];

  for (const [index, [network, account, source]] of destinations.slice(0, count).entries()) {
    const token = crypto.randomUUID().replaceAll("-", "");

    const keys = {
      alpha: `AL-demo-${token}`,
      beta: `${token.slice(0, 4)}-${token.slice(4, 8)}-${token.slice(8, 12)}`,
      custom: `rtmps://ingest.example.com/live/${token}`,
    };

    const eventUrl = index === 0 ? `https://www.example.com/events/${date}` : "";

    const result = await insertKey(
      env,
      { date, network, account, eventUrl, key: keys[network] },
      {
        source,
        submissionId: `dev-seed:${date}:${index}`,
      },
    );

    if (!result.ok) throw new Error(`Could not seed ${network} on ${date} (${result.reason})`);

    if (!result.created) continue;

    const received = new Date(now - (240 - index * 55 - offset * 40) * minute).toISOString();

    await env.DB.prepare("UPDATE stream_keys SET created_at = ?, updated_at = ?, status = ? WHERE id = ?")
      .bind(received, received, index === 3 ? "disabled" : "active", result.row.id)
      .run();

    added++;
  }

  return added;
}

async function seedHistory(db: D1Database, date: string, timeZone: string) {
  const video = await scheduledVideo(db, date);
  if (!video?.id.startsWith("demo-video-") || !video.durationSeconds) return false;

  const start = zonedEpoch(date, "20:00", timeZone);
  const at = (minutes: number) => new Date(start + minutes * minute).toISOString();
  const end = video.durationSeconds / 60;
  const id = `demo-run-${date}`;

  const [event] = await db.batch([
    db
      .prepare(`INSERT INTO stream_events
      (date, status, start_time, video_name, playlist_source, run_id, play_verified, decided_at, finished_at, updated_at)
      SELECT ?, 'DONE', '20:00', ?, 'database', ?, 1, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM runs WHERE date = ?) ON CONFLICT(profile_id, date) DO NOTHING`)
      .bind(date, video.name, id, at(-20), at(end), at(end + 3), date),
    db
      .prepare(`INSERT INTO runs
      (id, date, state, server_type, location, hourly_price, created_at, ready_at, ended_at, deleted_at,
       verified_output_count)
      SELECT ?, ?, 'DONE', 'cx33', 'nbg1', 0.0088, ?, ?, ?, ?, 3
      WHERE EXISTS (SELECT 1 FROM stream_events WHERE date = ? AND run_id = ?) ON CONFLICT(id) DO NOTHING`)
      .bind(id, date, at(-19), at(-16), at(end), at(end + 3), date, id),
  ]);

  return event!.meta.changes > 0;
}
