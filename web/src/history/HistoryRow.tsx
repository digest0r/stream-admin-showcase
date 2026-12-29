import type { ReactNode } from "react";
import { longDate } from "../ui";

type Props = {
  date: string;
  open: string | null;
  onOpen: (date: string | null) => void;
  disabled?: boolean;
  heading: ReactNode;
  children: ReactNode;
};

/** Past and upcoming stream dates expand the same way. Schedulers can open only today's date. */
export function HistoryRow({ date, open, onOpen, disabled, heading, children }: Props) {
  const expanded = !disabled && date === open;

  return (
    <li className={expanded ? "open" : undefined}>
      <button
        type="button"
        className={disabled ? "history-row summary" : "history-row"}
        aria-expanded={disabled ? undefined : expanded}
        aria-disabled={disabled}
        onClick={() => !disabled && onOpen(expanded ? null : date)}
      >
        <span className="history-date">
          {longDate(date)}
          <small>{date}</small>
        </span>
        {heading}
      </button>
      {expanded && <div className="history-detail">{children}</div>}
    </li>
  );
}
