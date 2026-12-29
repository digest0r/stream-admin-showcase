import { useId, useRef } from "react";
import { t } from "../i18n";
import { formatKeyDate, parseKeyDate } from "./key-date";

const K = t.keys;

export function KeyDateField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const iso = parseKeyDate(value);
  const canPickDate = typeof HTMLInputElement.prototype.showPicker === "function";

  return (
    <div className="key-date-field">
      <label htmlFor={id}>{K.date}</label>
      <div className="key-date-entry">
        <input
          id={id}
          className="mono"
          required
          value={value}
          autoComplete="off"
          spellCheck={false}
          placeholder={K.datePlaceholder}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            if (iso && formatKeyDate(iso) !== value) onChange(formatKeyDate(iso));
          }}
        />
        {canPickDate && (
          <>
            <input
              ref={picker}
              className="key-date-native"
              type="date"
              lang={t.locale}
              aria-hidden="true"
              tabIndex={-1}
              value={iso ?? ""}
              onChange={(event) => onChange(formatKeyDate(event.target.value))}
            />
            <button
              type="button"
              className="key-date-button"
              aria-label={K.pickDate}
              onClick={() => picker.current?.showPicker()}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
                <rect x="2.5" y="3.5" width="11" height="10" rx="1" />
                <path d="M5 2v3m6-3v3M3 7h10" />
              </svg>
            </button>
          </>
        )}
      </div>
      {error && (
        <span className="field-error" id={`${id}-error`}>
          {error}
        </span>
      )}
    </div>
  );
}
