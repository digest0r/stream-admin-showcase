/** Settings in D1: reading the typed `Config`, the raw values for the form, and writing one value. */

import type { Rundown } from "../events/day";
import { type Notice, notice } from "../notices";
import {
  DEFAULT_PROFILE,
  isSettingKey,
  SETTING_KEYS,
  SETTINGS,
  type SettingKey,
  settingScope,
  validateSetting,
} from "./setting-schema";

export type PlaylistSource = "sheet" | "database";

export type Config = {
  schedule: {
    decisionTime: string;
    startTime: string;
    timeZone: string;
    autoMode: boolean;
    rundown: Rundown;
    playlistSource: PlaylistSource;
  };
  hetzner: { serverType: string; fallbacks: string[]; locations: string[]; image: string; maxHours: number };
  media: { image: string; url: string; restreamKey: string };
  google: { playlistSheetId: string; playlistSheetName: string; logsFolderId: string };
  alerts: { telegramChatId: string };
};

/** Raw stored values with defaults filled in, for the settings form. Invalid stored JSON falls back to the default. */
export async function readValues(db: D1Database) {
  // One query for both scopes: instance settings and the default profile's.
  const rows = await db
    .prepare(
      `SELECT 'instance' AS scope, key, value, updated_at FROM settings
       UNION ALL SELECT 'profile', key, value, updated_at FROM profile_settings WHERE profile_id = ?`,
    )
    .bind(DEFAULT_PROFILE)
    .all<{ scope: "instance" | "profile"; key: string; value: string; updated_at: string }>();

  const values = Object.fromEntries(SETTING_KEYS.map((key) => [key, SETTINGS[key].fallback])) as Record<
    SettingKey,
    unknown
  >;

  const updatedAt: Partial<Record<SettingKey, string>> = {};

  for (const row of rows.results) {
    if (!isSettingKey(row.key) || settingScope(row.key) !== row.scope) continue;

    try {
      const parsed: unknown = JSON.parse(row.value);
      if (SETTINGS[row.key].check(parsed) !== null) throw new Error("fails validation");

      values[row.key] = parsed;
      updatedAt[row.key] = row.updated_at;
    } catch {
      console.error(`Invalid value stored for setting ${row.key}; using the default`);
    }
  }

  return { values, updatedAt };
}

export async function readConfig(db: D1Database): Promise<Config> {
  const { values: v } = await readValues(db);
  const str = (key: SettingKey) => v[key] as string;
  const list = (key: SettingKey) => v[key] as string[];

  return {
    schedule: {
      decisionTime: str("stream.decision_time"),
      startTime: str("stream.start_time"),
      timeZone: str("stream.timezone"),
      playlistSource: v["stream.playlist_source"] as PlaylistSource,
      autoMode: str("stream.auto_mode") === "true",
      rundown: v["stream.rundown"] as Rundown,
    },
    hetzner: {
      serverType: str("hetzner.server_type"),
      fallbacks: list("hetzner.server_type_fallbacks"),
      locations: list("hetzner.locations"),
      image: str("hetzner.image"),
      maxHours: Number(str("hetzner.max_hours")),
    },
    media: { image: str("media.image"), url: str("media.url"), restreamKey: str("media.restream_key") },
    google: {
      playlistSheetId: str("google.playlist_sheet_id"),
      playlistSheetName: str("google.playlist_sheet_name"),
      logsFolderId: str("google.drive_logs_folder_id"),
    },
    alerts: { telegramChatId: str("alerts.telegram_chat_id") },
  };
}

/** Stores a validated setting. A rejected value comes back as a notice with the rule in `detail`. */
export async function writeSetting(db: D1Database, key: string, value: unknown): Promise<Notice | null> {
  if (!isSettingKey(key)) return notice("config.unknown_setting", { key });

  const error = validateSetting(key, value);
  if (error) return notice("config.invalid_setting", { key, detail: error });

  const write =
    settingScope(key) === "profile"
      ? db
          .prepare(
            `INSERT INTO profile_settings (profile_id, key, value, updated_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             ON CONFLICT(profile_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          )
          .bind(DEFAULT_PROFILE, key, JSON.stringify(value))
      : db
          .prepare(
            `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          )
          .bind(key, JSON.stringify(value));

  await write.run();
  return null;
}
