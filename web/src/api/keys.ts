/** Stream keys: listed by hint, revealed one at a time to admins. */
import { at, getJson, send, withQuery } from "./client";

export type Network = "alpha" | "beta" | "custom";

export type StreamKey = {
  id: string;
  date: string;
  network: Network;
  keyHint: string;
  eventUrl: string;
  account: string;
  source: "form" | "admin";
  status: "active" | "disabled" | "used" | "purged";
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
};

export type KeyFields = { date: string; network: Network; key: string; eventUrl: string; account: string };

/** The listed keys, with the stream's time zone and its own "today". */
export type KeyList = { keys: StreamKey[]; timeZone: string; today: string };

export type KeyPatch = Partial<KeyFields> & { status?: "active" | "disabled" };

export const keysApi = {
  listKeys: (from?: string) => getJson<KeyList>(withQuery("/api/stream-keys", "from", from)),
  dayKeys: (date: string) => getJson<KeyList>(withQuery("/api/stream-keys", "date", date)),
  revealKey: (id: string) =>
    getJson<{ key: string }>(`${at("/api/stream-keys", id)}/reveal`, { method: "POST", cache: "no-store" }),
  createKey: (fields: KeyFields) => send("/api/stream-keys", "POST", fields),
  updateKey: (id: string, patch: KeyPatch) => send(at("/api/stream-keys", id), "PATCH", patch),
  deleteKey: (id: string) => send(at("/api/stream-keys", id), "DELETE"),
};
