/** Date formatters by time zone. The first one in an isolate costs about 10 ms of CPU, so it is made at startup. */

export const DEFAULT_TIME_ZONE = "Europe/Bratislava";

/** The default zone is created while the module loads, which does not count towards a request's or cron tick's CPU. */
const formatters = new Map([[DEFAULT_TIME_ZONE, createFormatter(DEFAULT_TIME_ZONE)]]);

/** The shared formatter of a zone; throws a RangeError when the zone is not a valid IANA name. */
export function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  const known = formatters.get(timeZone);
  if (known) return known;

  const formatter = createFormatter(timeZone);
  formatters.set(timeZone, formatter);
  return formatter;
}

function createFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
