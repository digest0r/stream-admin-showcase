import { useMemo } from "react";
import { t } from "../i18n";

/** Share one formatter per table. History includes the year for older submissions. */
export function useReceivedAt(timeZone: string, includeYear = false) {
  const format = useMemo(
    () =>
      new Intl.DateTimeFormat(t.locale, {
        timeZone,
        year: includeYear ? "numeric" : undefined,
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    [timeZone, includeYear],
  );

  return (iso: string) => (
    <time dateTime={iso} title={`${t.keys.columns.receivedAt} · ${timeZone}`}>
      {format.format(new Date(iso))}
    </time>
  );
}
