/** An opened History day: its facts at a glance, then its keys and each server run, folded until asked for. */
import { type AutomationDay, type Run, say } from "../api";
import { t } from "../i18n";
import { clock } from "../ui";
import { KeysFold } from "./KeysFold";
import type { Tally } from "./KeyTally";
import { RunFold } from "./RunFold";

const H = t.history;

export function DayDetail({
  date,
  day,
  runs,
  tally,
  timeZone,
  asOf,
}: {
  date: string;
  day?: AutomationDay;
  runs: Run[];
  tally: Tally;
  timeZone: string;
  asOf: number;
}) {
  return (
    <>
      {(day?.startTime || day?.finishedAt) && (
        <dl className="history-facts">
          {day.startTime && <Fact label={H.facts.startTime} value={day.startTime} />}
          {day.finishedAt && <Fact label={H.facts.videoEnded} value={clock(day.finishedAt, timeZone)} />}
        </dl>
      )}
      {day?.reason && day.videoName && <p className="quiet-text">{say(day.reason, day.reasonNotice)}</p>}
      <KeysFold date={date} tally={tally} />
      {runs.length === 0 ? (
        <p className="quiet-text">{H.noServer}</p>
      ) : (
        runs.map((run) => <RunFold key={run.id} run={run} timeZone={timeZone} asOf={asOf} />)
      )}
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="mono">{value}</dd>
    </div>
  );
}
