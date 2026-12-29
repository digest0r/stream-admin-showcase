import type { HistoryMonth } from "../api";
import { t } from "../i18n";
import { monthLabel } from "../ui";
import { costLabel } from "./HistoryList";

const H = t.history;

export function MonthTotal({
  month,
  monthToDate,
  comparison = false,
}: {
  month: HistoryMonth;
  monthToDate: boolean;
  comparison?: boolean;
}) {
  return (
    <div className="history-total">
      <p className="label">{comparison ? H.previousMonth : H.selectedMonth}</p>
      <h3>
        {monthLabel(month.month)}
        {monthToDate && <small> {H.monthToDate}</small>}
      </h3>
      <p className="mono history-total-amount">{costLabel(month.cost, month.unpricedRuns > 0)}</p>
      <p className="quiet-text">{H.broadcastDays(month.broadcastDays)}</p>
      {month.unpricedRuns > 0 && <p className="quiet-text">{H.unpricedRuns(month.unpricedRuns)}</p>}
    </div>
  );
}
