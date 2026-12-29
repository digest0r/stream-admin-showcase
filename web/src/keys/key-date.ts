import { t } from "../i18n";
import { calendarDate } from "../ui";

/** An ISO day as people type it here, day first: 01/12/2026 or 01.12.2026, by language. */
export function formatKeyDate(iso: string): string {
  return iso.split("-").reverse().join(t.keys.dateSeparator);
}

/** The ISO day for a typed day-first date, with either separator; null when there is no such day. */
export function parseKeyDate(value: string): string | null {
  const parts = /^(\d{1,2})[./]\s*(\d{1,2})[./]\s*(\d{4})$/.exec(value.trim());
  if (!parts) return null;

  const [, day, month, year] = parts;
  if (Number(year) < 100) return null;

  const iso = `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
  const date = calendarDate(iso);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(`${iso}T`) ? iso : null;
}
