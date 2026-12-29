/** Today's keys next to the restream's outputs: which key is on the server, which is missing, which output has no key. */
import type { StreamKey, StreamStatus } from "../api";

/**
 * Where a key stands against the server: `onServer` has an output, `missing` should have one and does not,
 * `notGoing` is disabled, `noServer` waits for a restream, `purged` was erased after the stream (kept for the overview).
 */
export type KeySync = "onServer" | "missing" | "notGoing" | "noServer" | "purged";

export type DestinationRow = { key: StreamKey; sync: KeySync; live: boolean };

export type StrayOutput = { id: string; label: string; enabled: boolean };

export type Destinations = {
  rows: DestinationRow[];
  stray: StrayOutput[];
  live: number;
  expected: number;
  missing: number;
  purged: number;
};

/**
 * The day's keys (purged ones too, so the day stays readable after the stream) matched to the restream's outputs
 * by the key the Worker found for each.
 */
export function destinations(keys: StreamKey[], stream: StreamStatus | null): Destinations {
  const outputs = stream?.restream ? (stream.outputs ?? []) : [];
  const onServer = new Set(outputs.map((output) => output.keyId));
  const live = new Set(outputs.filter((output) => output.enabled).map((output) => output.keyId));

  const rows = keys.map(
    (key): DestinationRow => ({
      key,
      sync: syncOf(key, !!stream?.restream, onServer.has(key.id)),
      live: live.has(key.id),
    }),
  );

  return {
    rows,
    stray: outputs.filter((output) => !output.keyId),
    live: rows.filter((row) => row.live).length,
    expected: rows.filter((row) => row.sync !== "notGoing" && row.sync !== "purged").length,
    missing: rows.filter((row) => row.sync === "missing").length,
    purged: rows.filter((row) => row.sync === "purged").length,
  };
}

function syncOf(key: StreamKey, restream: boolean, onServer: boolean): KeySync {
  if (onServer) return "onServer";

  if (key.status === "purged") return "purged";

  if (key.status === "disabled") return "notGoing";

  return restream ? "missing" : "noServer";
}
