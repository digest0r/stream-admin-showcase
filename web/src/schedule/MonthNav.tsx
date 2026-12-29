import type { ReactNode } from "react";
import { t } from "../i18n";
import { monthLabel } from "../ui";
import { adjacentMonth } from "./format";

const S = t.schedule;

/**
 * The shown month's name with previous, current and next buttons; `null` means the current month. `children` are
 * the month's own view options, put before the buttons.
 */
export function MonthNav({
  month,
  onChange,
  children,
}: {
  month: string;
  onChange: (month: string | null) => void;
  children?: ReactNode;
}) {
  return (
    <div className="schedule-toolbar">
      <h2>{monthLabel(month)}</h2>
      <div className="actions">
        {children}
        <button
          type="button"
          className="ghost"
          aria-label={S.previous}
          disabled={month === "0100-01"}
          onClick={() => onChange(adjacentMonth(month, -1))}
        >
          ←
        </button>
        <button type="button" className="ghost" onClick={() => onChange(null)}>
          {S.current}
        </button>
        <button
          type="button"
          className="ghost"
          aria-label={S.next}
          disabled={month === "9999-12"}
          onClick={() => onChange(adjacentMonth(month, 1))}
        >
          →
        </button>
      </div>
    </div>
  );
}
