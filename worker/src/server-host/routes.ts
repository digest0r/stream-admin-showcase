/** Server host routes: the Hetzner catalog for the Setup screen (admin only). */
import type { Hono } from "hono";
import { getSecret } from "../config";
import type { AppEnv } from "../env";
import { adminOnly } from "../http";
import { notice, reply } from "../notices";
import { HetznerError, hetznerApi, listLocations, listServerTypes } from "./hetzner";

/** The Hetzner catalog for the Setup screen. */
export function serverHostRoutes(app: Hono<AppEnv>) {
  app.use("/api/hetzner/*", adminOnly);

  app.get("/api/hetzner/catalog", async (context) => {
    const token = await getSecret(context.env, "hetzner.api_token");
    if (!token) return reply(context, 422, notice("hetzner.token_first"));

    const api = hetznerApi(context.env, token);

    try {
      const [serverTypes, locations] = await Promise.all([listServerTypes(api), listLocations(api)]);
      return context.json({ serverTypes, locations });
    } catch (error) {
      if (error instanceof HetznerError) return reply(context, 502, notice("hetzner.error", { detail: error.message }));

      throw error;
    }
  });
}
