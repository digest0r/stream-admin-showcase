/** Pure rules of the daily automation: no I/O, no clock. */
import { type Notice, notice } from "../notices";
import { zoneFormatter } from "../time-zone";

export type DayDecision =
  | { kind: "no-stream"; reason: Notice }
  | { kind: "stream"; startTime: string; videoName: string; playlistUrl: string; failoverUrl: string };

type Parts = { date: string; hour: number; minute: number; second: number };
export type RundownStepId = (typeof RUNDOWN_STEPS)[number];

/** Seconds from the start time to each rundown step (negative is before). Strictly increasing in RUNDOWN_STEPS order. */
export type Rundown = Record<RundownStepId, number>;

export type StepId = RundownStepId | "disable-all" | "remove-restream" | "purge-keys" | "archive" | "teardown";
export type Step = { id: StepId; at: number };

/** The steps before and around the start time, in the order they run. Their offsets are the rundown setting. */
export const RUNDOWN_STEPS = ["init", "refresh-1", "refresh-2", "enable", "play", "disable-failover"] as const;

export const DEFAULT_RUNDOWN: Rundown = {
  init: -600,
  "refresh-1": -300,
  "refresh-2": -60,
  enable: -15,
  play: 13,
  "disable-failover": 20,
};

/** A rundown step may sit at most this far from the start time. */
export const RUNDOWN_LIMIT_S = 3 * 3600;

/** The server must answer by this step; Setup warns when the decision leaves less than MIN_DECISION_LEAD_MIN before it. */
export const READY_BY_STEP: RundownStepId = "refresh-2";

export const MIN_DECISION_LEAD_MIN = 15;
export const PLAY_RETRY_MS = 25_000;
export const MAX_PLAY_ATTEMPTS = 8;

/** The clean-up after the detected end of the video, in order. */
export const AFTER_END_STEPS = ["disable-all", "remove-restream", "purge-keys", "archive", "teardown"] as const;

/** The sheet's columns: date (`2026-11-20`, with an optional start time after it), title, video link, failover link. */
const DATE_CELL = /^(\d{4}-\d{2}-\d{2})(?:\s+((?:[01]\d|2[0-3]):[0-5]\d))?$/;

/** The sheet row for the date decides the day; a time in its date cell overrides the configured start time. */
export function decideDay(rows: string[][], date: string, defaultStart: string): DayDecision {
  for (const [dateCell = "", title = "", videoLink = "", failoverLink = ""] of rows) {
    const match = DATE_CELL.exec(dateCell.trim());
    if (match?.[1] !== date) continue;

    const playlistUrl = videoLink.trim();
    if (!playlistUrl) return { kind: "no-stream", reason: notice("day.no_playlist", { label: date }) };

    return {
      kind: "stream",
      startTime: match[2] ?? defaultStart,
      videoName: title.trim(),
      playlistUrl,
      failoverUrl: failoverLink.trim(),
    };
  }

  return { kind: "no-stream", reason: notice("day.no_row", { label: date }) };
}

export function extractDriveId(urlOrId: string): string {
  const trimmed = urlOrId.trim();

  const match =
    trimmed.match(/\/(?:file|folders)\/(?:d\/)?([A-Za-z0-9_-]{10,})/) ?? trimmed.match(/[?&]id=([A-Za-z0-9_-]{10,})/);

  if (match) return match[1]!;

  if (/^[A-Za-z0-9_-]{10,200}$/.test(trimmed)) return trimmed;

  throw new Error("Cannot extract a Google Drive ID from the link");
}

export function zonedParts(epochMs: number, timeZone: string): Parts {
  const formatted = Object.fromEntries(
    zoneFormatter(timeZone)
      .formatToParts(epochMs)
      .map((part) => [part.type, part.value]),
  );

  return {
    date: `${formatted.year}-${formatted.month}-${formatted.day}`,
    hour: Number(formatted.hour),
    minute: Number(formatted.minute),
    second: Number(formatted.second),
  };
}

/** Epoch ms of a local wall-clock time on a local date. */
export function zonedEpoch(date: string, hhmm: string, timeZone: string): number {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const [hour, minute] = hhmm.split(":").map(Number) as [number, number];
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const seen = zonedParts(guess, timeZone);
  const [sy, sm, sd] = seen.date.split("-").map(Number) as [number, number, number];
  const offset = Date.UTC(sy, sm - 1, sd, seen.hour, seen.minute, seen.second) - guess;
  return guess - offset;
}

export function rundownProblem(value: unknown): string | null {
  const message = `Must give whole seconds (±${RUNDOWN_LIMIT_S}) for ${RUNDOWN_STEPS.join(", ")}, each later than the one before`;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return message;

  const entries = value as Record<string, unknown>;
  if (Object.keys(entries).length !== RUNDOWN_STEPS.length) return message;

  let previous = Number.NEGATIVE_INFINITY;

  for (const id of RUNDOWN_STEPS) {
    const offset = entries[id];

    if (!Number.isInteger(offset) || Math.abs(offset as number) > RUNDOWN_LIMIT_S || (offset as number) <= previous)
      return message;

    previous = offset as number;
  }

  return null;
}

/** The rundown around the start time, plus the post-finish sequence anchored to the detected end. */
export function buildSchedule(input: {
  startEpoch: number;
  rundown: Rundown;
  playAttempts: number;
  finishedAtEpoch: number | null;
}): Step[] {
  const { startEpoch: start, rundown } = input;

  const steps: Step[] = RUNDOWN_STEPS.map((id) => ({
    id,
    at: start + rundown[id] * 1000 + (id === "play" ? input.playAttempts * PLAY_RETRY_MS : 0),
  }));

  if (input.finishedAtEpoch !== null) {
    const end = input.finishedAtEpoch;

    // Every 5 s after the end, in order.
    steps.push(...AFTER_END_STEPS.map((id, index) => ({ id, at: end + (index + 1) * 5_000 })));
  }

  return steps;
}
