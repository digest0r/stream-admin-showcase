/** Alert routes: a test message through one channel (admin only, under the /api/settings guard). */
import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { notice, reply } from "../notices";
import { isAlertProvider, testAlert } from ".";

/** Sends a test message through one channel. */
export function alertRoutes(app: Hono<AppEnv>) {
  app.post("/api/settings/alerts/:provider/test", async (context) => {
    const provider = context.req.param("provider");
    if (!isAlertProvider(provider)) return reply(context, 404, notice("http.not_found"));

    const result = await testAlert(context.env, provider);
    if (result === "unconfigured") return reply(context, 422, notice("alert.unconfigured"));

    if (result !== "sent") return reply(context, 502, notice("alert.delivery_failed"));

    return context.body(null, 204);
  });
}
