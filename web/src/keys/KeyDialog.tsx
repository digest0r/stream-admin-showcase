import { useEffect, useRef, useState } from "react";
import { ApiError, api, type KeyFields, type StreamKey } from "../api";
import { t } from "../i18n";
import { FormDialog, secretInput } from "../ui";
import { KeyDateField } from "./KeyDateField";
import { formatKeyDate, parseKeyDate } from "./key-date";
import { describe, emptyForm, NETWORKS, networkLabel } from "./shared";

type KeyDialogProps = {
  onClose: () => void;
  onSaved: () => void;
} & ({ date: string } | { row: StreamKey });

const K = t.keys;

export function KeyDialog(props: KeyDialogProps) {
  const editing = "row" in props ? props.row : undefined;

  const [fields, setFields] = useState<KeyFields>(() => {
    if ("date" in props) return emptyForm(formatKeyDate(props.date));

    const { date, network, account, eventUrl } = props.row;
    return { date: formatKeyDate(date), network, account, eventUrl, key: "" };
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const account = useRef<HTMLInputElement>(null);
  const needsKey = !editing || fields.network !== editing.network;
  const set = (name: keyof KeyFields, value: string) => setFields((current) => ({ ...current, [name]: value }));

  useEffect(() => {
    if (editing?.id) account.current?.focus();
  }, [editing?.id]);

  async function submit() {
    const date = parseKeyDate(fields.date);
    if (!date) return setErrors({ date: "date_invalid" });

    setErrors({});

    try {
      if (editing) {
        // A blank key keeps the stored value.
        const { key, ...changes } = { ...fields, date };

        await api.updateKey(editing.id, key ? { ...changes, key } : changes);
      } else {
        await api.createKey({ ...fields, date });
      }
    } catch (reason) {
      if (reason instanceof ApiError && Object.keys(reason.fieldErrors).length) return setErrors(reason.fieldErrors);

      if (reason instanceof ApiError) throw new Error(describe(reason.message));

      throw reason;
    }

    props.onClose();
    props.onSaved();
  }

  const error = (name: string) => (errors[name] ? <span className="field-error">{describe(errors[name])}</span> : null);

  return (
    <FormDialog
      title={editing ? K.edit(networkLabel(editing.network), editing.keyHint) : K.add}
      onClose={props.onClose}
      onSubmit={submit}
      submitLabel={editing ? K.saveChanges : K.add}
    >
      <div className="key-form">
        <KeyDateField
          value={fields.date}
          error={errors.date ? describe(errors.date) : undefined}
          onChange={(value) => {
            set("date", value);
            setErrors((current) => ({ ...current, date: "" }));
          }}
        />
        <label>
          {K.network}
          <select value={fields.network} onChange={(event) => set("network", event.target.value)}>
            {NETWORKS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          {error("network")}
        </label>
        <label className="key-form-wide">
          {K.key}
          <input
            {...secretInput}
            value={fields.key}
            required={needsKey}
            placeholder={needsKey ? K.keyPlaceholder : K.keepKey(editing.keyHint)}
            onChange={(event) => set("key", event.target.value)}
          />
          {error("key")}
        </label>
        <label className="key-form-account">
          {K.account}
          <input
            ref={account}
            value={fields.account}
            required
            onChange={(event) => set("account", event.target.value)}
          />
          {error("account")}
        </label>
        <label className="key-form-wide">
          {K.eventUrl}
          <input type="url" value={fields.eventUrl} onChange={(event) => set("eventUrl", event.target.value)} />
          {error("eventUrl")}
        </label>
      </div>
    </FormDialog>
  );
}
