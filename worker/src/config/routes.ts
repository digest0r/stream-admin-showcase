/** Settings and secrets routes (admin only). */
import type { Hono } from "hono";
import { alertChannels } from "../alerts";
import type { AppEnv } from "../env";
import { adminOnly, jsonBody } from "../http";
import { notice, reply } from "../notices";
import { clearSecret, readSettingsView, writeSecret, writeSetting } from ".";

/** Settings, secrets and setup status. */
export function configRoutes(app: Hono<AppEnv>) {
  app.use("/api/settings", adminOnly);

  app.use("/api/settings/*", adminOnly);

  app.use("/api/secrets/*", adminOnly);

  app.get("/api/settings", async (context) => {
    return context.json({
      ...(await readSettingsView(context.env.DB)),
      alerts: alertChannels(),
    });
  });

  app.put("/api/settings/:key", async (context) => {
    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const problem = await writeSetting(context.env.DB, context.req.param("key"), parsed.body.value);
    return problem ? reply(context, 422, problem) : context.body(null, 204);
  });

  app.put("/api/secrets/:name", async (context) => {
    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    if (typeof parsed.body.value !== "string") return reply(context, 422, notice("http.secret_not_string"));

    const result = await writeSecret(context.env, context.req.param("name"), parsed.body.value, context.get("user"));
    return result.notice ? reply(context, result.status ?? 422, result.notice) : context.body(null, 204);
  });

  app.delete("/api/secrets/:name", async (context) => {
    const problem = await clearSecret(context.env, context.req.param("name"));
    return problem ? reply(context, 422, problem) : context.body(null, 204);
  });
}
