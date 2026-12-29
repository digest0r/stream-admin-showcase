import { useRef, useState } from "react";
import { api, type HistoryView } from "../api";
import { t } from "../i18n";
import { monthLabel, usePoll, useToast } from "../ui";
import { HistoryKeys } from "./HistoryKeys";
import { HistoryList } from "./HistoryList";
import { MonthTotal } from "./MonthTotal";
import { UpcomingDays } from "./UpcomingDays";

const H = t.history;

export function History({ summary = false }: { summary?: boolean }) {
  const [data, setData] = useState<HistoryView | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);
  const flash = useToast();

  async function load(month: string | null) {
    const id = ++requestId.current;
    setLoading(true);

    try {
      const history = summary
        ? await api.historySummary().then(({ timeZone, days }) => ({
            timeZone,
            asOf: Date.now(),
            currentMonth: null,
            month: null,
            months: [],
            runs: [],
            keyCounts: [],
            days: days.map((day) => ({
              ...day,
              reason: null,
              reasonNotice: null,
              runId: null,
              playVerified: false,
              finishedAt: null,
            })),
          }))
        : await api.history(month);

      if (id === requestId.current) setData(history);
    } catch (reason) {
      if (id === requestId.current) flash((reason as Error).message, "error");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  const reload = usePoll(() => load(selected), 60_000);
  const [revision, setRevision] = useState(0);

  function keysChanged() {
    setRevision((value) => value + 1);
    void reload();
  }

  if (!data) return <p className="loading">{H.loading}</p>;

  const month = selected ?? data.month;
  const index = data.months.findIndex((item) => item.month === month);
  const current = data.months[index];
  const previous = data.months[index + 1];

  return (
    <HistoryKeys.Provider value={{ revision, keysChanged }}>
      <section className="page">
        <h1 className="page-title">{H.title}</h1>
        {!summary && <UpcomingDays />}
        {!summary && current && (
          <section className="history-overview" aria-labelledby="history-cost-title">
            <div className="history-overview-heading">
              <h2 id="history-cost-title">{H.monthlyCosts}</h2>
              <label>
                <span className="label">{H.month}</span>
                <select
                  value={current.month}
                  onChange={(event) => {
                    const next = event.target.value;
                    setSelected(next);
                    void load(next);
                  }}
                >
                  {data.months.map(({ month }) => (
                    <option key={month} value={month}>
                      {monthLabel(month)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="history-totals">
              <MonthTotal month={current} monthToDate={current.month === data.currentMonth} />
              {previous && (
                <MonthTotal month={previous} monthToDate={previous.month === data.currentMonth} comparison />
              )}
            </div>
            <p className="history-cost-note">{H.costNote}</p>
          </section>
        )}
        {data.month === month ? (
          <HistoryList key={month} data={data} summary={summary} />
        ) : (
          loading && (
            <p className="loading" role="status">
              {H.loading}
            </p>
          )
        )}
      </section>
    </HistoryKeys.Provider>
  );
}
