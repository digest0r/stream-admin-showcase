/** Read-only views composed from several modules (admin only). */
import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { adminOnly } from "../http";
import { readTodayView } from "./today";

export function viewRoutes(app: Hono<AppEnv>) {
  app.use("/api/today", adminOnly);

  /**
   * Everything the Today screen shows. `run` + `after` (an event id) ask for only the newer log lines of that run;
   * `stream=1` adds the restream status of a READY run.
   */
  app.get("/api/today", async (context) =>
    context.json(
      await readTodayView(context.env, {
        run: context.req.query("run"),
        after: Number(context.req.query("after")),
        stream: context.req.query("stream") === "1",
      }),
    ),
  );
}
