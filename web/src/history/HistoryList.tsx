import { KeyRound } from "lucide-react";
import { useState } from "react";
import { type AutomationDay, type HistoryView, type KeyCount, type Run, say } from "../api";
import { t } from "../i18n";
import { euros, runCost } from "../ui";
import { DayDetail } from "./DayDetail";
import { HistoryRow } from "./HistoryRow";
import { KeysFold } from "./KeysFold";
import { tallyOf, tallyTotal } from "./KeyTally";

type Entry = { date: string; day?: AutomationDay; runs: Run[]; keys: KeyCount[] };

const H = t.history;
const DAY_WORDS: Record<AutomationDay["status"], string> = H.days;

export function costLabel(cost: number | null, unpriced: boolean) {
  if (cost === null) return "—";

  return unpriced ? H.knownCost(euros(cost)) : euros(cost);
}

/**
 * Past stream days and server runs, newest first, one card per date. A summary (for schedulers) opens only today's
 * card, and only to its keys: schedulers may read no other day's keys.
 */
export function HistoryList({ data, summary }: { data: HistoryView; summary: boolean }) {
  const today = zonedToday(data.timeZone);
  const [open, setOpen] = useState<string | null>(null);
  const entries = byDate(data, today);
  if (entries.length === 0) return <p className="quiet-text">{H.empty}</p>;

  return (
    <ol className="history">
      {entries.map(({ date, day, runs, keys }) => {
        const costs = runs.flatMap((run) => runCost(run, data.asOf) ?? []);
        const unpriced = runs.some((run) => run.serverId !== null && run.hourlyPrice === null);
        const cost = unpriced && costs.length === 0 ? null : costs.reduce((sum, item) => sum + item, 0);
        const tally = tallyOf(keys);
        const keyTotal = tallyTotal(tally);
        const status = day?.status ?? "NO_STREAM";
        const closed = summary && date !== today;

        return (
          <HistoryRow
            key={date}
            date={date}
            open={open}
            onOpen={setOpen}
            disabled={closed}
            heading={
              <>
                <span className={`pill pill-${status.toLowerCase()}`}>
                  {day || !runs.length ? DAY_WORDS[status] : H.byHand}
                </span>
                <span className="history-video">
                  {day?.videoName ?? (say(day?.reason ?? null, day?.reasonNotice) || "—")}
                  {day?.startTime && <small>{day.startTime}</small>}
                </span>
                {!summary && (
                  <span className="mono history-cost">
                    {runs.length > 0 && costLabel(cost, unpriced)}
                    {keyTotal > 0 && (
                      <span className="history-keys" title={H.keyCount(keyTotal)}>
                        <KeyRound size={14} aria-hidden="true" />
                        {keyTotal}
                      </span>
                    )}
                  </span>
                )}
              </>
            }
          >
            {summary ? (
              <KeysFold date={date} tally={tally} readOnly initiallyOpen />
            ) : (
              <DayDetail date={date} day={day} runs={runs} tally={tally} timeZone={data.timeZone} asOf={data.asOf} />
            )}
          </HistoryRow>
        );
      })}
    </ol>
  );
}

/** One entry per date with a stream day, a run or (up to today; later days are "upcoming") keys, newest first. */
function byDate(data: HistoryView, today: string): Entry[] {
  const entries = new Map<string, Entry>();
  const entry = (date: string) => entries.get(date) ?? entries.set(date, { date, runs: [], keys: [] }).get(date)!;
  for (const day of data.days) entry(day.date).day = day;
  for (const run of data.runs) entry(run.date).runs.push(run);

  for (const count of data.keyCounts)
    if (count.date <= today || entries.has(count.date)) entry(count.date).keys.push(count);

  return [...entries.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** Today's date in the stream's time zone (the dates in the list are in that zone too). */
function zonedToday(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );
}
