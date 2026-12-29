/** A day's keys folded under a header that already says how many there are per network; opening loads them. */
import { useContext, useState } from "react";
import type { StreamKey } from "../api";
import { t } from "../i18n";
import { DayKeys } from "../keys/DayKeys";
import { Fold } from "./Fold";
import { HistoryKeys } from "./HistoryKeys";
import { KeyTally, type Tally, tallyOf, tallyTotal } from "./KeyTally";

const H = t.history;

export function KeysFold({
  date,
  tally,
  readOnly = false,
  initiallyOpen = false,
}: {
  date: string;
  tally: Tally;
  readOnly?: boolean;
  initiallyOpen?: boolean;
}) {
  const { keysChanged } = useContext(HistoryKeys);

  // Once opened, the loaded keys are newer than the History response (an admin may have deleted one).
  const [loaded, setLoaded] = useState<StreamKey[] | null>(null);

  const shown = loaded ? tallyOf(loaded) : tally;
  const total = tallyTotal(shown);

  return (
    <Fold
      title={
        <>
          {H.keysTitle} <span className="fold-count mono">{total || H.noKeys}</span>
        </>
      }
      aside={<KeyTally tally={shown} />}
      initiallyOpen={initiallyOpen}
      disabled={total === 0 && !loaded}
    >
      <DayKeys date={date} readOnly={readOnly} onLoaded={setLoaded} onChanged={keysChanged} />
    </Fold>
  );
}
