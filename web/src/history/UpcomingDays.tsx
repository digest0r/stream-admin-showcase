/** Days after today that already have keys, soonest first, each opening to its keys. */
import { useContext, useState } from "react";
import { api, type StreamKey } from "../api";
import { t } from "../i18n";
import { useLoaded, useToastMessage } from "../ui";
import { HistoryKeys } from "./HistoryKeys";
import { HistoryRow } from "./HistoryRow";
import { KeysFold } from "./KeysFold";
import { type Tally, tallyOf, tallyTotal } from "./KeyTally";

const H = t.history;

export function UpcomingDays() {
  const { revision } = useContext(HistoryKeys);
  const [open, setOpen] = useState<string | null>(null);

  const { value: days, error } = useLoaded(async () => {
    const { keys, today } = await api.listKeys("today");
    return tallyByDay(keys.filter((key) => key.date > today));
  }, [revision]);

  useToastMessage(error);

  if (!days?.length) return null;

  return (
    <section className="history-upcoming" aria-labelledby="history-upcoming-title">
      <h2 className="label" id="history-upcoming-title">
        {H.upcoming}
      </h2>
      <ol className="history">
        {days.map(([date, tally]) => (
          <HistoryRow
            key={date}
            date={date}
            open={open}
            onOpen={setOpen}
            heading={
              <>
                <span className="pill pill-planned">{H.upcomingPill}</span>
                <span className="history-video">{H.keyCount(tallyTotal(tally))}</span>
              </>
            }
          >
            <KeysFold date={date} tally={tally} initiallyOpen />
          </HistoryRow>
        ))}
      </ol>
    </section>
  );
}

function tallyByDay(keys: StreamKey[]): [string, Tally][] {
  const dates = [...new Set(keys.map((key) => key.date))].sort();

  return dates.map((date) => [date, tallyOf(keys.filter((key) => key.date === date))]);
}
