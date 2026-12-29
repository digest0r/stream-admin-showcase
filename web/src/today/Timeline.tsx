/** The day's steps in order: what is done, what happens now, what only waits (with how long), where a stopped day halted. */
import { Check } from "lucide-react";
import { t } from "../i18n";
import { duration } from "../ui";
import type { Row } from "./view";

type State = "done" | "now" | "waiting" | "halted" | "later";

const T = t.today.stepState;

export function Timeline({
  rows,
  stopped,
  autoMode,
  now,
}: {
  rows: Row[];
  stopped: boolean;
  autoMode: boolean;
  now: number;
}) {
  const next = autoMode || stopped ? rows.findIndex((row) => !row.done) : -1;

  return (
    <section className="panel steps" aria-labelledby="steps-title">
      <h2 className="label" id="steps-title">
        {t.today.timeline}
      </h2>
      <ol>
        {rows.map((row, index) => {
          const state = rowState(row, index === next, stopped, now);

          return (
            <li key={row.key} className={`is-${state}`} aria-current={state === "now" ? "step" : undefined}>
              <time>{row.time}</time>
              <span className="step-mark" aria-hidden="true">
                {state === "done" && <Check size={11} strokeWidth={3.5} />}
              </span>
              <span>
                {row.label}
                {row.detail && <small>{row.detail}</small>}
                {state !== "done" && state !== "later" && (
                  <small className="step-state">{stateText(row, state, now)}</small>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** A step is done; the first one that is not is happening now (its time has come), waiting, or where the day halted. */
function rowState(row: Row, isNext: boolean, stopped: boolean, now: number): State {
  if (row.done) return "done";

  if (!isNext) return "later";

  if (stopped) return "halted";

  return row.at !== null && row.at <= now ? "now" : "waiting";
}

function stateText(row: Row, state: State, now: number) {
  if (state === "halted") return T.halted;

  if (state === "now") return T.now;

  return row.at === null ? T.waiting : T.waitingFor(duration(row.at - now));
}
