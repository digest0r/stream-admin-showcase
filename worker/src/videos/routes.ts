/** Video library and in-app schedule routes. */
import type { Hono } from "hono";
import { readConfig } from "../config";
import type { AppEnv } from "../env";
import { zonedParts } from "../events/day";
import { jsonBody } from "../http";
import { notice, reply } from "../notices";
import { isIsoDate } from "../stream-keys/admin";
import { assignVideo, createVideo, listSchedule, listVideos, parseVideo, setVideoHidden, updateVideo } from ".";

/** The video library and the in-app schedule. */
export function videoRoutes(app: Hono<AppEnv>) {
  app.get("/api/videos", async (context) => {
    const { DB } = context.env;
    const { schedule } = await readConfig(DB);
    return context.json({ videos: await listVideos(DB), source: schedule.playlistSource });
  });

  app.post("/api/videos", async (context) => {
    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const input = parseVideo(parsed.body);
    if ("error" in input) return reply(context, 422, notice(input.error));

    return context.json({ video: await createVideo(context.env.DB, input.video) }, 201);
  });

  app.put("/api/videos/:id", async (context) => {
    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const input = parseVideo(parsed.body);
    if ("error" in input) return reply(context, 422, notice(input.error));

    const video = await updateVideo(context.env.DB, context.req.param("id"), input.video);
    return video ? context.json({ video }) : reply(context, 404, notice("http.not_found"));
  });

  app.patch("/api/videos/:id", async (context) => {
    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const { hidden } = parsed.body;
    if (typeof hidden !== "boolean") return reply(context, 422, notice("video.invalid_visibility"));

    const video = await setVideoHidden(context.env.DB, context.req.param("id"), hidden);
    return video ? context.json({ video }) : reply(context, 404, notice("http.not_found"));
  });

  app.get("/api/schedule", async (context) => {
    const { DB } = context.env;
    const { schedule } = await readConfig(DB);
    const today = zonedParts(Date.now(), schedule.timeZone).date;
    const month = context.req.query("month") ?? today.slice(0, 7);
    if (!isIsoDate(`${month}-01`)) return reply(context, 422, notice("http.invalid_month"));

    const { playlistSource: source, startTime } = schedule;
    return context.json({ today, month, source, startTime, days: await listSchedule(DB, month) });
  });

  app.put("/api/schedule/:date", async (context) => {
    const date = context.req.param("date");
    if (!isIsoDate(date)) return reply(context, 422, notice("http.invalid_date"));

    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const { videoId } = parsed.body;

    if (videoId !== null && (typeof videoId !== "string" || !videoId || videoId.length > 200))
      return reply(context, 422, notice("schedule.invalid_video"));

    if (!(await assignVideo(context.env.DB, date, videoId)))
      return reply(context, 422, notice("schedule.invalid_video"));

    return context.body(null, 204);
  });
}
