/** Every stored setting: its default, its rule, and whether it belongs to the instance or the profile. */
import { DEFAULT_RUNDOWN, rundownProblem } from "../events/day";
import { DEFAULT_TIME_ZONE, zoneFormatter } from "../time-zone";

export type Rule = { fallback: unknown; check: (value: unknown) => string | null };

export type SettingKey = keyof typeof SETTINGS;

/** Hetzner server type, location and image names. */
export const HETZNER_IDENTIFIER = /^[a-z0-9][a-z0-9.-]{0,62}$/;

/** Google Drive file/folder and Sheets IDs. */
export const GOOGLE_ID = /^[A-Za-z0-9_-]{10,200}$/;

export const text =
  (pattern: RegExp, message: string) =>
  (value: unknown): string | null =>
    typeof value === "string" && value.length <= 500 && pattern.test(value) ? null : message;

export const identifierList = (value: unknown): string | null =>
  Array.isArray(value) &&
  value.length <= 10 &&
  new Set(value).size === value.length &&
  value.every((entry) => typeof entry === "string" && HETZNER_IDENTIFIER.test(entry))
    ? null
    : "Must contain at most 10 unique Hetzner identifiers";

/** Registry, path and tag; the boot script quotes it, and this keeps it a single plain word. */
const CONTAINER_IMAGE = /^[a-z0-9][a-z0-9._/-]*(:\d+\/[a-z0-9._/-]+)?:[\w][\w.-]{0,127}$/;

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const OPTIONAL_GOOGLE_ID = /^(|[A-Za-z0-9_-]{10,200})$/;

/** Every stored setting: its default and validation. Values are stored as JSON. */
export const SETTINGS = {
  "stream.decision_time": { fallback: "17:30", check: text(HHMM, "Must use 24-hour HH:MM format") },
  "stream.start_time": { fallback: "20:00", check: text(HHMM, "Must use 24-hour HH:MM format") },
  "stream.timezone": { fallback: DEFAULT_TIME_ZONE, check: timeZone },
  "stream.playlist_source": { fallback: "database", check: text(/^(sheet|database)$/, "Choose sheet or database") },
  // Seconds from the start time to each step before and around it.
  "stream.rundown": { fallback: DEFAULT_RUNDOWN, check: rundownProblem },
  // Off until the owner turns it on: the automation creates paid servers and goes live on its own.
  "stream.auto_mode": { fallback: "false", check: text(/^(true|false)$/, "Must be true or false") },
  "hetzner.server_type": { fallback: "cpx22", check: text(HETZNER_IDENTIFIER, "Must be a Hetzner identifier") },
  "hetzner.server_type_fallbacks": { fallback: [], check: identifierList },
  "hetzner.locations": { fallback: [], check: identifierList },
  "hetzner.image": { fallback: "ubuntu-26.04", check: text(HETZNER_IDENTIFIER, "Must be a Hetzner identifier") },
  "hetzner.max_hours": {
    fallback: "6",
    check: text(/^([1-9]|1\d|2[0-4])$/, "Must be a whole number of hours, 1-24"),
  },
  "media.image": {
    fallback: "registry.example.com/media-server:1.0.0",
    check: text(
      CONTAINER_IMAGE,
      "Must be a container image with a tag, such as registry.example.com/media-server:1.0.0",
    ),
  },
  "media.url": {
    fallback: "https://media.example.com",
    check: text(
      /^(https:\/\/[a-z0-9.-]+(:\d+)?|http:\/\/localhost:\d+)$/i,
      "Must be an https URL without a path (http only for localhost)",
    ),
  },
  "media.restream_key": {
    fallback: "live",
    check: text(/^[A-Za-z0-9_-]{1,40}$/, "Must be 1-40 letters, digits, - or _"),
  },
  "google.playlist_sheet_id": { fallback: "", check: text(OPTIONAL_GOOGLE_ID, "Must be empty or a valid Google ID") },
  "google.playlist_sheet_name": {
    fallback: "",
    check: text(/^[^\p{Cc}!]{0,100}$/u, "Must be a sheet tab name of at most 100 characters"),
  },
  "google.drive_logs_folder_id": {
    fallback: "",
    check: text(OPTIONAL_GOOGLE_ID, "Must be empty or a valid Google ID"),
  },
  "alerts.telegram_chat_id": {
    fallback: "",
    check: text(/^(|-?[1-9]\d{0,15})$/, "Must be empty or a numeric Telegram chat ID"),
  },
} satisfies Record<string, Rule>;

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export const isSettingKey = (key: string): key is SettingKey => Object.hasOwn(SETTINGS, key);

/** The profile whose settings the instance runs on until there is a second one (ADR-0007). */
export const DEFAULT_PROFILE = "default";

/**
 * Settings of one recurring stream, stored per stream profile in `profile_settings`; every other key is an instance
 * setting in `settings`.
 */
export const PROFILE_SETTINGS = new Set<SettingKey>([
  "stream.decision_time",
  "stream.start_time",
  "stream.timezone",
  "stream.playlist_source",
  "stream.rundown",
  "stream.auto_mode",
  "hetzner.server_type",
  "hetzner.server_type_fallbacks",
  "hetzner.locations",
  "hetzner.image",
  "hetzner.max_hours",
  "media.image",
  "media.restream_key",
  "google.playlist_sheet_id",
  "google.playlist_sheet_name",
]);

export const settingScope = (key: SettingKey): "profile" | "instance" =>
  PROFILE_SETTINGS.has(key) ? "profile" : "instance";

export function validateSetting(key: string, value: unknown): string | null {
  return isSettingKey(key) ? SETTINGS[key].check(value) : "Unknown setting";
}

export function timeZone(value: unknown): string | null {
  if (typeof value !== "string") return "Must be a valid IANA time zone";

  try {
    zoneFormatter(value);
    return null;
  } catch {
    return "Must be a valid IANA time zone";
  }
}
