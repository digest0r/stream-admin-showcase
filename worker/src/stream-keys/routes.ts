/** Stream key routes: the signed public intake and the dashboard's key management. */
import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { adminOnly } from "../http";
import { notice, reply } from "../notices";
import { handleCreate, handleDelete, handleList, handleReveal, handleUpdate } from "./admin";
import { handleIntake } from "./intake";

/** The signed intake route of the intake hostname; registered before Access. */
export function intakeRoutes(app: Hono<AppEnv>) {
  app.all("/v1/stream-keys", handleIntake);
}

/** Key management: schedulers read, admins change and reveal. */
export function streamKeyRoutes(app: Hono<AppEnv>) {
  app.use("/api/stream-keys", async (context, next) => {
    if (context.req.method !== "GET" && context.get("role") !== "admin")
      return reply(context, 403, notice("auth.forbidden"));

    await next();
  });

  app.use("/api/stream-keys/:id", adminOnly);

  app.get("/api/stream-keys", handleList);

  app.post("/api/stream-keys", handleCreate);

  app.post("/api/stream-keys/:id/reveal", adminOnly, handleReveal);

  app.patch("/api/stream-keys/:id", handleUpdate);

  app.delete("/api/stream-keys/:id", handleDelete);
}
