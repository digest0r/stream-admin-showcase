/** The stream date field and the calendar it is checked against. */
export type DateErrorCode = "date_invalid" | "date_in_past" | "date_too_far";

export type DateResult = { ok: true; value: string } | { ok: false; error: DateErrorCode };

/** Used when the caller has no configured zone; the Worker passes its stream profile's. */
export const STREAM_TIMEZONE = "Europe/Bratislava";

/** The form offers today plus the next 6 days. */
export const MAX_DAYS_AHEAD = 6;

/** Today as YYYY-MM-DD in the stream's time zone. */
export function todayIso(now: Date = new Date(), timeZone: string = STREAM_TIMEZONE): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Whole days from today (in `timeZone`) to `iso`; null when unparsable. */
export function daysFromToday(iso: string, now: Date = new Date(), timeZone: string = STREAM_TIMEZONE): number | null {
  const target = parseIso(iso);
  const today = parseIso(todayIso(now, timeZone));
  if (!target || !today) return null;

  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

export function validateDate(raw: string, now: Date = new Date(), timeZone: string = STREAM_TIMEZONE): DateResult {
  const iso = raw.trim();
  const diff = daysFromToday(iso, now, timeZone);
  if (diff === null) return { ok: false, error: "date_invalid" };

  if (diff < 0) return { ok: false, error: "date_in_past" };

  if (diff > MAX_DAYS_AHEAD) return { ok: false, error: "date_too_far" };

  return { ok: true, value: iso };
}

export function parseIso(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;

  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));

  // Rejects 2026-02-31 and friends.
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    return null;
  }

  return d;
}
