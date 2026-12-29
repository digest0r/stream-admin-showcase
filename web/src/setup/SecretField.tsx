import { type SubmitEvent, useState } from "react";
import { ApiError, api } from "../api";
import { t } from "../i18n";
import { errorText, secretInput, useToast } from "../ui";
import { problem, type SecretDef, type SectionProps, T, words } from "./words";

export function SecretField({ def, data, reload }: { def: SecretDef } & Pick<SectionProps, "data" | "reload">) {
  const flash = useToast();
  const meta = data.secrets.find((secret) => secret.name === def.name);
  const { label, help } = words(def.name);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  function closeEditor() {
    setValue("");
    setError(undefined);
    setEditing(false);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !value || busy) return;

    void change(value);
  }

  async function change(next: string | null) {
    if (busy || (next === null && !confirm(T.confirmClear(label)))) return;

    setBusy(true);
    setError(undefined);

    try {
      if (next === null) await api.clearSecret(def.name);
      else await api.saveSecret(def.name, next);

      closeEditor();
      flash(next === null ? T.secretCleared(label) : T.secretSaved(label));
      await reload();
    } catch (reason) {
      if (next !== null && reason instanceof ApiError && reason.status === 422) setError(problem(def.name, reason));
      else flash(errorText(reason), "error");
    } finally {
      setBusy(false);
    }
  }

  const ending = meta?.hint.match(/…\S+$/)?.[0];

  const stored = meta
    ? [
        T.secretSet,
        ending,
        new Date(meta.updatedAt).toLocaleDateString(t.locale, { day: "numeric", month: "numeric", year: "numeric" }),
      ]
        .filter(Boolean)
        .join(" · ")
    : T.secretNotSet;

  return (
    <form className="secret" autoComplete="off" onSubmit={submit}>
      <fieldset disabled={busy}>
        <div className="secret-head">
          <span className="field-label">{label}</span>
          <span className={`secret-state${meta ? "" : " missing"}`}>{stored}</span>
          {!editing && (
            <span className="secret-actions">
              <button type="button" className="link" onClick={() => setEditing(true)}>
                {meta ? T.replace : T.addSecret}
              </button>
              {meta && (
                <button type="button" className="link" onClick={() => void change(null)}>
                  {T.clear}
                </button>
              )}
            </span>
          )}
        </div>
        {editing && (
          <>
            <div className="row">
              {def.multiline ? (
                <textarea
                  aria-label={label}
                  rows={4}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                />
              ) : (
                <input
                  {...secretInput}
                  aria-label={label}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                />
              )}
              <button type="submit" className="primary" disabled={!value}>
                {t.common.save}
              </button>
              <button type="button" className="ghost" onClick={closeEditor}>
                {t.common.cancel}
              </button>
            </div>
            {error ? <span className="field-error">{error}</span> : help && <span className="field-help">{help}</span>}
          </>
        )}
      </fieldset>
    </form>
  );
}
