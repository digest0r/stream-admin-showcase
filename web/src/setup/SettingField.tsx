/** A setting field: saves on blur or Enter, shows its own validation message. */
import { useEffect, useState } from "react";
import { ApiError } from "../api";
import { t } from "../i18n";
import { clockSeconds } from "../plan-time";
import { useToast } from "../ui";
import { Labelled } from "./Labelled";
import { type FieldDef, problem, str, T, words } from "./words";

/** Saves on blur or Enter when the value changed; shows the field's validation message under the input. */
export function SettingField({
  def,
  value,
  save,
}: {
  def: FieldDef;
  value: unknown;
  save: (key: string, value: unknown) => Promise<void>;
}) {
  const flash = useToast();
  const stored = str(value);
  const { label, help, invalid } = words(def.key);
  const [draft, setDraft] = useState(stored);
  const [state, setState] = useState<{ error?: string; saving?: boolean }>({});
  useEffect(() => setDraft(stored), [stored]);

  async function commit(next = draft) {
    if (next === stored) return;

    if (def.type === "time" && (next.length !== 5 || clockSeconds(next) === null)) return setState({ error: invalid });

    setState({ saving: true });

    try {
      await save(def.key, next);
      setState({});
      flash(t.common.saved, "ok", label);
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 422) setState({ error: problem(def.key, reason) });
      else {
        setState({});
        flash(problem(def.key, reason), "error", label);
      }
    }
  }

  if (def.type === "playlistSource")
    return (
      <Labelled label={label} help={help} error={state.error}>
        <select value={stored} disabled={state.saving} onChange={(event) => void commit(event.target.value)}>
          {Object.entries(t.schedule.sources).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </Labelled>
    );

  return (
    <Labelled label={label} help={help} error={state.error}>
      <input
        className={def.type === "time" ? "plan-clock" : undefined}
        autoComplete="off"
        placeholder={def.type === "time" ? T.clockFormat : undefined}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          setState({});
        }}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === "Enter") void commit();
        }}
      />
    </Labelled>
  );
}
