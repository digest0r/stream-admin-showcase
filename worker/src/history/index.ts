import { listEventsInMonth } from "../events/stream-event";
import { listRunsInMonth } from "../runs";
import { countKeysInMonth } from "../stream-keys/store";

type MonthSummary = {
  month: string;
  cost: number | null;
  unpricedRuns: number;
  broadcastDays: number;
};

/** Group by the stored stream date. Each run's cost belongs to that day, even if it runs past midnight. */
export async function readHistory(db: D1Database, selectedMonth?: string) {
  const asOf = Date.now();

  const { results: months } = await db
    .prepare(
      `WITH monthly AS (
         SELECT substr(date, 1, 7) AS month, count(*) FILTER (WHERE status = 'DONE') AS broadcastDays,
                NULL AS cost, 0 AS unpricedRuns
         FROM stream_events GROUP BY month
         UNION ALL
         SELECT substr(date, 1, 7) AS month, 0 AS broadcastDays,
                sum(max(0, coalesce(unixepoch(deleted_at, 'subsec'), ?) - unixepoch(created_at, 'subsec'))
                    / 3600 * hourly_price) AS cost,
                count(*) FILTER (WHERE server_id IS NOT NULL AND hourly_price IS NULL) AS unpricedRuns
         FROM runs GROUP BY month
       )
       SELECT month, sum(broadcastDays) AS broadcastDays, sum(unpricedRuns) AS unpricedRuns,
              CASE WHEN sum(unpricedRuns) = 0 THEN coalesce(sum(cost), 0) ELSE sum(cost) END AS cost
       FROM monthly GROUP BY month ORDER BY month DESC`,
    )
    .bind(asOf / 1000)
    .all<MonthSummary>();

  const month = selectedMonth ?? months[0]?.month ?? null;

  const [days, runs, keyCounts] = month
    ? await Promise.all([listEventsInMonth(db, month), listRunsInMonth(db, month), countKeysInMonth(db, month)])
    : [[], [], []];

  return { month, months, days, runs, keyCounts, asOf };
}
