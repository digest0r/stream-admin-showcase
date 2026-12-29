const DAY_SECONDS = 24 * 60 * 60;

/** The value from a native time input: HH:MM, optionally with seconds. */
export function clockSeconds(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(value);
  if (!match) return null;

  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0);
}

export function wallClock(seconds: number): string {
  const wrapped = ((seconds % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS;

  return [Math.floor(wrapped / 3600), Math.floor(wrapped / 60) % 60, wrapped % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/** Within the rundown's three-hour window, the closest time is unambiguous across midnight. */
export function offsetFromStart(time: number, start: number): number {
  const offset = time - start;
  const halfDay = DAY_SECONDS / 2;
  if (offset > halfDay) return offset - DAY_SECONDS;

  if (offset < -halfDay) return offset + DAY_SECONDS;

  return offset;
}
