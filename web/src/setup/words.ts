/** The Setup screen's words and field kinds by key, and the small helpers its fields share. */
import { ApiError, type Integration, type SettingsResponse } from "../api";
import { t } from "../i18n";
import { errorText } from "../ui";

export type FieldDef = { key: string; type?: "time" | "playlistSource" };

export type SecretDef = { name: string; multiline?: boolean };

export type AlertChannel = SettingsResponse["alerts"][number];

export type Words = { label: string; help?: string; invalid?: string };

export type SectionProps = {
  id: Integration;
  data: SettingsResponse;
  reload: () => Promise<unknown>;
  save: (key: string, value: unknown) => Promise<void>;
};

export const T = t.setup;

/** How a setting is edited when it is not a plain text field. */
export const FIELD_TYPES: Partial<Record<string, FieldDef["type"]>> = {
  "stream.playlist_source": "playlistSource",
  "stream.decision_time": "time",
  "stream.start_time": "time",
};

/** Settings set once and almost never changed, kept behind "More". */
export const RARE = new Set([
  "stream.timezone",
  "hetzner.image",
  "hetzner.max_hours",
  "media.image",
  "media.restream_key",
]);

export const MULTILINE = new Set(["google.service_account"]);

export const fieldDef = (key: string): FieldDef => ({ key, type: FIELD_TYPES[key] });

export const secretDef = (name: string): SecretDef => ({ name, multiline: MULTILINE.has(name) });

/** Label, help and validation message of every setting and secret, by its key. */
export const WORDS = new Map<string, Words>([
  ...Object.values(T.sections).flatMap((section) =>
    Object.entries(section).filter((entry): entry is [string, Words] => typeof entry[1] === "object"),
  ),
  ...Object.entries(T.alerts.fields),
  ["hetzner.locations", { label: T.locationsField }],
]);

export const words = (key: string): Words => WORDS.get(key) ?? { label: key };

export const list = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

export const str = (value: unknown) => (typeof value === "string" ? value : "");

/** A rejected value gets this field's own message; anything else (network, server) keeps the error's text. */
export const problem = (key: string, reason: unknown) =>
  reason instanceof ApiError && reason.status === 422 ? (words(key).invalid ?? T.invalid) : errorText(reason);
