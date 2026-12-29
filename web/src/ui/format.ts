import { t } from "../i18n";

// A stream date is a calendar day. Only actual timestamps are converted to the profile's time zone.
const monthFormat = new Intl.DateTimeFormat(t.locale, { month: "long", year: "numeric", timeZone: "UTC" });

const dayFormat = new Intl.DateTimeFormat(t.locale, { day: "numeric", month: "numeric", timeZone: "UTC" });
const weekdayFormat = new Intl.DateTimeFormat(t.locale, { weekday: "short", timeZone: "UTC" });

const longFormat = new Intl.DateTimeFormat(t.locale, {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

export const calendarDate = (date: string) => new Date(`${date}T00:00:00Z`);
export const monthLabel = (month: string) => monthFormat.format(calendarDate(`${month}-01`));
export const shortDate = (date: string) => dayFormat.format(calendarDate(date));
export const weekday = (date: string) => weekdayFormat.format(calendarDate(date));
export const longDate = (date: string) => longFormat.format(calendarDate(date));

export const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

export function clock(iso: string | number, timeZone: string, seconds = false): string {
  return new Intl.DateTimeFormat(t.locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: seconds ? "2-digit" : undefined,
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** 7_384_000 → "02:03:04". */
export function duration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const parts = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

export function euros(amount: number): string {
  const digits = amount < 1 ? 3 : 2;

  return amount.toLocaleString(t.locale, {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** What a run has cost so far: hours since creation (until deletion) × the hourly price. */
export function runCost(
  run: { hourlyPrice: number | null; createdAt: string; deletedAt: string | null },
  now = Date.now(),
) {
  if (run.hourlyPrice === null) return null;

  const end = run.deletedAt ? Date.parse(run.deletedAt) : now;
  return (Math.max(0, end - Date.parse(run.createdAt)) / 3_600_000) * run.hourlyPrice;
}
