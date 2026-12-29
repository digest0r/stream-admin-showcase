/** Automation routes (admin only): the plan of the day and the actions on today's stream event. */
import type { Hono } from "hono";
import { readConfig } from "../config";
import type { AppEnv } from "../env";
import { adminOnly } from "../http";
import { notice, reply } from "../notices";
import { activeRun } from "../runs";
import { zonedParts } from "./day";
import { decide, describeToday, readDecision } from "./engine";
import { getEvent, listRecentEvents, resetEvent, skipEvent } from "./stream-event";

/** The plan of the day and the actions on today's stream event. */
export function automationRoutes(app: Hono<AppEnv>) {
  app.use("/api/automation", adminOnly);

  app.use("/api/automation/*", adminOnly);

  app.get("/api/automation", async (context) => {
    const { schedule } = await readConfig(context.env.DB);

    const [today, days] = await Promise.all([
      describeToday(context.env, Date.now(), schedule),
      listRecentEvents(context.env.DB),
    ]);

    return context.json({ autoMode: schedule.autoMode, today, days });
  });

  app.post("/api/automation/skip-today", async (context) => {
    const { schedule } = await readConfig(context.env.DB);
    const ok = await skipEvent(context.env.DB, zonedParts(Date.now(), schedule.timeZone).date);
    return ok ? context.body(null, 204) : reply(context, 409, notice("http.today_has_run"));
  });

  /** Runs the same playlist check as the scheduled decision, without saving it or ordering a server. */
  app.post("/api/automation/check-today", async (context) => {
    const { env } = context;
    const config = await readConfig(env.DB);
    const nowMs = Date.now();
    const { date } = zonedParts(nowMs, config.schedule.timeZone);

    try {
      const decision = await readDecision(env, config, date, nowMs);
      if (!decision) return reply(context, 409, notice("http.no_sheet"));

      if (decision.status === "NO_STREAM") return context.json(decision);

      const { status, startTime, videoName } = decision;

      return context.json({
        status,
        startTime,
        videoName,
        ...(decision.status === "FAILED" && { reason: decision.reason }),
      });
    } catch {
      return config.schedule.playlistSource === "sheet"
        ? reply(context, 502, notice("http.playlist_check_failed"))
        : reply(context, 502, notice("http.schedule_check_failed"));
    }
  });

  /** Decides today now instead of at the next tick or the decision time; a stream day orders its server right away. */
  app.post("/api/automation/decide-now", async (context) => {
    const { env } = context;
    const config = await readConfig(env.DB);
    if (!config.schedule.autoMode) return reply(context, 409, notice("http.auto_off"));

    const date = zonedParts(Date.now(), config.schedule.timeZone).date;
    if (await getEvent(env.DB, date)) return reply(context, 409, notice("http.already_decided"));

    await decide(env, config, date, Date.now(), { early: true });
    return (await getEvent(env.DB, date)) ? context.body(null, 204) : reply(context, 409, notice("http.no_sheet"));
  });

  app.post("/api/automation/reset-today", async (context) => {
    const { env } = context;
    const { schedule } = await readConfig(env.DB);
    if (await activeRun(env.DB)) return reply(context, 409, notice("http.reset_has_run"));

    const ok = await resetEvent(env.DB, zonedParts(Date.now(), schedule.timeZone).date);
    return ok ? context.body(null, 204) : reply(context, 409, notice("http.reset_not_ended"));
  });
}
