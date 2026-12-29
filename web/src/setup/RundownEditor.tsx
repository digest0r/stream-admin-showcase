/** The rundown editor: clock times shown, offsets from the start stored; rules come from the Worker. */
import { type SubmitEvent, useEffect, useState } from "react";
import { ApiError, type SettingsResponse } from "../api";
import { t } from "../i18n";
import { clockSeconds, offsetFromStart, wallClock } from "../plan-time";
import { errorText, useToast } from "../ui";
import { str, T } from "./words";

type Rundown = Record<string, number>;
type RundownDraft = Record<keyof Rundown, number | string>;

const stepName = (id: string) => t.today.steps[id as keyof typeof t.today.steps] ?? id;
const RD = T.rundown;

/** Edit the default clock times while storing offsets so a playlist start-time override shifts the whole rundown. */
export function RundownEditor({
  data,
  save,
}: {
  data: SettingsResponse;
  save: (key: string, value: unknown) => Promise<void>;
}) {
  // Step order, defaults and the readiness advice come from the Worker.
  const { steps, defaults, readyBy: READY_BY, minLeadMinutes } = data.rundown;

  const stored = (data.values["stream.rundown"] as Rundown | undefined) ?? defaults;
  const [draft, setDraft] = useState<RundownDraft>(stored);
  const flash = useToast();
  const [invalidClock, setInvalidClock] = useState(false);
  const [busy, setBusy] = useState(false);
  const storedKey = JSON.stringify(stored);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset the drafts only when the stored rundown changes
  useEffect(() => setDraft(stored), [storedKey]);

  const changed = steps.some((id) => draft[id] !== stored[id]);
  const isDefault = steps.every((id) => draft[id] === defaults[id]);

  async function commit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed || busy) return;

    if (steps.some((id) => typeof draft[id] === "string")) {
      setInvalidClock(true);
      return flash(RD.invalidClock, "error");
    }

    setBusy(true);

    try {
      await save("stream.rundown", draft);
      setInvalidClock(false);
      flash(t.common.saved);
    } catch (reason) {
      flash(reason instanceof ApiError && reason.status === 422 ? RD.invalid : errorText(reason), "error");
    } finally {
      setBusy(false);
    }
  }

  const start = clockSeconds(str(data.values["stream.start_time"]));
  const decision = clockSeconds(str(data.values["stream.decision_time"]));
  let warning: string | null = null;

  if (start !== null && decision !== null) {
    const readyOffset = draft[READY_BY];
    const readyBy = start + (typeof readyOffset === "number" ? readyOffset : stored[READY_BY]);
    const lead = Math.floor((readyBy - decision) / 60);

    if (decision >= start) warning = RD.late(wallClock(decision).slice(0, 5), wallClock(start).slice(0, 5));
    else if (lead < minLeadMinutes) warning = RD.tight(Math.max(0, lead), stepName(READY_BY), wallClock(readyBy));
  }

  return (
    <form className="rundown" onSubmit={commit}>
      <fieldset disabled={busy || start === null}>
        <legend className="field-label">{RD.title}</legend>
        <p className="field-help">{RD.lead}</p>
        <div className="rundown-steps">
          {steps.map((id) => {
            const offset = draft[id];

            return (
              <div className="rundown-step" key={id}>
                <span id={`rundown-${id}-label`}>{stepName(id)}</span>
                <input
                  className="plan-clock"
                  placeholder={RD.clockFormat}
                  aria-labelledby={`rundown-${id}-label`}
                  aria-describedby={`rundown-${id}-relative`}
                  aria-invalid={invalidClock && typeof offset === "string"}
                  value={clockValue(offset, start)}
                  onChange={(event) => {
                    if (start === null) return;

                    const value = event.target.value;
                    const time = clockSeconds(value);
                    const next = value.length === 8 && time !== null ? offsetFromStart(time, start) : value;
                    setDraft((current) => ({ ...current, [id]: next }));
                    setInvalidClock(false);
                  }}
                />
                <span className="field-help" id={`rundown-${id}-relative`}>
                  {typeof offset === "number" && RD.relative(offset)}
                </span>
              </div>
            );
          })}
        </div>
        <div className="row wrap">
          <button type="submit" className="primary" disabled={!changed}>
            {busy ? t.common.working : RD.save}
          </button>
          {!isDefault && (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setDraft(defaults);
                setInvalidClock(false);
              }}
            >
              {RD.reset}
            </button>
          )}
        </div>
      </fieldset>
      {warning && <p className="field-error">{warning}</p>}
    </form>
  );
}

/** What a step's clock field shows: the text being typed, or the step's wall-clock time once the start is known. */
function clockValue(offset: string | number, start: number | null) {
  if (typeof offset === "string") return offset;

  return start === null ? "" : wallClock(start + offset);
}
