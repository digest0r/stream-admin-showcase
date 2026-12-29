/** History routes: the reduced summary for schedulers and the full history for admins. */
import type { Hono } from "hono";
import { readConfig } from "../config";
import type { AppEnv } from "../env";
import { zonedParts } from "../events/day";
import { listRecentEvents } from "../events/stream-event";
import { adminOnly } from "../http";
import { notice, reply } from "../notices";
import { readHistory } from ".";

/** The reduced summary for schedulers and the full history for admins. */
export function historyRoutes(app: Hono<AppEnv>) {
  app.get("/api/history-summary", async (context) => {
    const { schedule } = await readConfig(context.env.DB);
    const days = await listRecentEvents(context.env.DB);

    return context.json({
      timeZone: schedule.timeZone,
      days: days.map(({ date, status, videoName, startTime }) => ({ date, status, videoName, startTime })),
    });
  });

  app.get("/api/history", adminOnly, async (context) => {
    const month = context.req.query("month");

    if (month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
      return reply(context, 422, notice("http.invalid_month"));

    const { DB } = context.env;
    const [{ schedule }, history] = await Promise.all([readConfig(DB), readHistory(DB, month)]);
    const { timeZone } = schedule;
    const currentMonth = zonedParts(history.asOf, timeZone).date.slice(0, 7);
    return context.json({ timeZone, currentMonth, ...history });
  });
}
