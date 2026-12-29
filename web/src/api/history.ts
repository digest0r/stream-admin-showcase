/** Past stream events and runs, with costs per month. */
import type { AutomationDay } from "./automation";
import { getJson, withQuery } from "./client";
import type { Network } from "./keys";
import type { Run } from "./runs";

export type HistorySummaryDay = Pick<AutomationDay, "date" | "status" | "videoName" | "startTime">;

/** How many keys a day had on one network. */
export type KeyCount = { date: string; network: Network; count: number };

export type HistoryMonth = { month: string; cost: number | null; unpricedRuns: number; broadcastDays: number };

export type HistoryView = {
  timeZone: string;
  asOf: number;
  currentMonth: string | null;
  month: string | null;
  months: HistoryMonth[];
  days: AutomationDay[];
  runs: Run[];
  keyCounts: KeyCount[];
};

export const historyApi = {
  history: (month: string | null) => getJson<HistoryView>(withQuery("/api/history", "month", month)),
  historySummary: () => getJson<{ timeZone: string; days: HistorySummaryDay[] }>("/api/history-summary"),
};
