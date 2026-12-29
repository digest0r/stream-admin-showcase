/** Manual restream control of a READY run (admin only, under the /api/runs/* guard). */
import type { Context, Hono } from "hono";
import { readConfig } from "../config";
import type { AppEnv, Bindings } from "../env";
import { jsonBody } from "../http";
import { notice, reply } from "../notices";
import { openRestream, type Restream, RestreamBackendError } from ".";

/** Status, sync, outputs and play of a run's restream. */
export function restreamRoutes(app: Hono<AppEnv>) {
  app.get("/api/runs/:id/stream", (context) =>
    withRestream(context, async (restream) => context.json(await restream.status())),
  );

  app.post("/api/runs/:id/stream/setup", async (context) => {
    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const body = parsed.body as { playlistFileId?: unknown; failoverFileId?: unknown };
    const id = /^[A-Za-z0-9_-]{10,200}$/;

    for (const field of [body.playlistFileId, body.failoverFileId]) {
      if (field !== undefined && field !== "" && (typeof field !== "string" || !id.test(field)))
        return reply(context, 422, notice("http.drive_ids"));
    }

    return withRestream(context, async (restream) => {
      // A manual sync never marks keys used: a test run must not lock the day's real keys.
      const { acceptedKeyIds: _accepted, ...summary } = await restream.setup({
        playlistFileId: (body.playlistFileId as string) || undefined,
        failoverFileId: (body.failoverFileId as string) || undefined,
      });

      return context.json(summary);
    });
  });

  app.post("/api/runs/:id/stream/enable", (context) =>
    withRestream(context, async (restream) =>
      (await restream.setOutputsEnabled(true))
        ? context.body(null, 204)
        : reply(context, 409, notice("restream.not_set_up")),
    ),
  );

  app.post("/api/runs/:id/stream/disable", (context) =>
    withRestream(context, async (restream) =>
      (await restream.setOutputsEnabled(false))
        ? context.body(null, 204)
        : reply(context, 409, notice("restream.not_set_up")),
    ),
  );

  app.delete("/api/runs/:id/stream/outputs/:outputId", (context) =>
    withRestream(context, async (restream) => {
      const refused = await restream.removeStrayOutput(context.req.param("outputId"));
      return refused ? reply(context, 409, refused) : context.body(null, 204);
    }),
  );

  app.post("/api/runs/:id/stream/play", async (context) => {
    const parsed = await jsonBody(context);
    const fileId = "body" in parsed && typeof parsed.body?.value === "string" ? parsed.body.value : undefined;

    return withRestream(context, async (restream) => {
      const result = await restream.play(fileId);
      return result.ok ? context.json(result) : reply(context, 409, result.notice);
    });
  });
}

/** Wraps restream calls: network failures become a 502 with a short message and never echo upstream bodies. */
async function withRestream(
  context: { env: Bindings; req: { param(name: string): string }; json: Context["json"] },
  work: (restream: Restream) => Promise<Response>,
) {
  const prepared = await openRestream(context.env, await readConfig(context.env.DB), context.req.param("id"));
  if (!prepared.ok) return reply(context, prepared.status, prepared.notice);

  try {
    return await work(prepared.restream);
  } catch (error) {
    if (error instanceof RestreamBackendError || (error instanceof Error && error.name === "TimeoutError"))
      return reply(context, 502, notice("http.media_rejected"));

    throw error;
  }
}
