/**
 * The Worker's entry: the host gate, Access and session checks, each module's routes in order, the static dashboard,
 * and the per-minute cron. Routes live next to their module (`<module>/routes.ts`).
 */
import { Hono } from "hono";
import { requireAccess } from "./access";
import { accountRoutes, authRoutes, requireSession } from "./accounts/routes";
import { retryAlerts } from "./alerts";
import { alertRoutes } from "./alerts/routes";
import { configRoutes } from "./config/routes";
import type { AppEnv, Bindings } from "./env";
import { runTick } from "./events/engine";
import { automationRoutes } from "./events/routes";
import { historyRoutes } from "./history/routes";
import { notice, reply } from "./notices";
import { restreamRoutes } from "./restream/routes";
import { runRoutes } from "./runs/routes";
import { serverHostRoutes } from "./server-host/routes";
import { intakeRoutes, streamKeyRoutes } from "./stream-keys/routes";
import { videoRoutes } from "./videos/routes";
import { viewRoutes } from "./views/routes";

const app = new Hono<AppEnv>();

app.onError((error, context) => {
  console.error(error.message);
  return reply(context, 500, notice("http.internal"));
});

// Two hostnames, one Worker. The intake host is not behind Cloudflare Access and serves only the
// signed intake route; the admin host never serves /v1/*.
app.use("*", async (context, next) => {
  const intakeHost = context.env.INTAKE_HOSTNAME;
  const onIntakeHost = !!intakeHost && new URL(context.req.url).hostname === intakeHost;
  const isIntakePath = context.req.path === "/v1/stream-keys";

  if (onIntakeHost ? !isIntakePath : context.req.path.startsWith("/v1/"))
    return reply(context, 404, notice("http.not_found"));

  await next();
});

intakeRoutes(app);

app.use("/api/*", requireAccess);
authRoutes(app);
app.use("/api/*", requireSession);
accountRoutes(app);
app.get("/api/health", (context) => context.json({ ok: true, service: "stream-admin" }));

// Each module registers its role guards before its routes.
configRoutes(app);

alertRoutes(app);
videoRoutes(app);
streamKeyRoutes(app);
serverHostRoutes(app);
runRoutes(app);
restreamRoutes(app);
historyRoutes(app);
automationRoutes(app);
viewRoutes(app);

app.all("*", (context) => context.env.ASSETS.fetch(context.req.raw));

// Every minute: the hard-stop sweep and, when automatic mode is on, the day's due steps.
export default Object.assign(app, {
  scheduled(_controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
    ctx.waitUntil(runTick({ ...env, deferAlert: (delivery) => ctx.waitUntil(delivery) }));
    ctx.waitUntil(retryAlerts(env));
  },
});
