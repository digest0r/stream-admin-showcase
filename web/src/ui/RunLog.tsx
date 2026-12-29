/** A run's event log, newest first, with a filter for warnings and errors. */
import { useState } from "react";
import { type RunEvent, say } from "../api";
import { t } from "../i18n";
import { clock } from "./format";
import { Segmented } from "./Segmented";

const T = t.today;

export function RunLog({
  events,
  date,
  timeZone,
  empty,
}: {
  events: RunEvent[];
  date?: string;
  timeZone: string;
  empty: string;
}) {
  const [problems, setProblems] = useState(false);
  const shown = [...(problems ? events.filter((event) => event.level !== "info") : events)].reverse();

  return (
    <section className="panel run-log">
      <div className="panel-head">
        <h2 className="label">
          {T.log}
          {date ? ` · ${date}` : ""}
        </h2>
        <Segmented
          label={T.log}
          value={problems ? "problems" : "all"}
          options={[
            { value: "all", label: T.logAll },
            { value: "problems", label: T.logProblems },
          ]}
          onChange={(value) => setProblems(value === "problems")}
        />
      </div>
      {shown.length === 0 ? (
        <p className="quiet-text">{problems ? T.logNoProblems : empty}</p>
      ) : (
        <ol className="log">
          {shown.map((event) => (
            <li key={event.id} className={`log-${event.level}`}>
              <time dateTime={event.ts}>{clock(event.ts, timeZone, true)}</time> {say(event.message, event.notice)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
