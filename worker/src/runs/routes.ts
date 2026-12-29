/** Server run routes (admin only): list, order, show and tear down. */
import type { Hono } from "hono";
import { reportAlert } from "../alerts";
import { readConfig } from "../config";
import type { AppEnv } from "../env";
import { zonedParts } from "../events/day";
import { adminOnly, jsonBody } from "../http";
import { notice, reply } from "../notices";
import { isIsoDate } from "../stream-keys/admin";
import { createRun, listRunEvents, listRuns, readActiveRun, readRun, teardownRun } from ".";

/** List, order, show and tear down runs. */
export function runRoutes(app: Hono<AppEnv>) {
  app.use("/api/runs", adminOnly);

  app.use("/api/runs/*", adminOnly);

  app.get("/api/runs", async (context) => {
    return context.json({
      active: await readActiveRun(context.env),
      runs: await listRuns(context.env.DB),
    });
  });

  app.post("/api/runs", async (context) => {
    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const body = parsed.body as { date?: unknown; serverType?: unknown; location?: unknown };
    const config = await readConfig(context.env.DB);
    const date = body.date === undefined ? zonedParts(Date.now(), config.schedule.timeZone).date : body.date;
    if (!isIsoDate(date)) return reply(context, 422, notice("http.invalid_date"));

    for (const field of [body.serverType, body.location])
      if (field !== undefined && typeof field !== "string") return reply(context, 422, notice("http.invalid_override"));

    const result = await createRun(
      context.env,
      config,
      date,
      { serverType: body.serverType as string | undefined, location: body.location as string | undefined },
      context.get("user"),
    );

    if (result.ok) return context.json({ run: result.run }, 201);

    if (result.runId)
      await reportAlert(
        context.env,
        `create:${result.runId}`,
        notice("alert.create_failed", { code: result.notice.code }),
        date,
        result.runId,
      );

    return reply(context, result.status, result.notice);
  });

  app.get("/api/runs/:id", async (context) => {
    const run = await readRun(context.env, context.req.param("id"));
    if (!run) return reply(context, 404, notice("run.not_found"));

    return context.json({ run, events: await listRunEvents(context.env.DB, run.id) });
  });

  app.post("/api/runs/:id/teardown", async (context) => {
    const result = await teardownRun(context.env, context.req.param("id"));
    return result.ok ? context.json({ run: result.run }) : reply(context, result.status, result.notice);
  });
}
