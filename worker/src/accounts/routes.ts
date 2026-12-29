/** Account routes: signing in and out (before the session check) and managing users (after it). */
import type { Context, Hono } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../env";
import { adminOnly, jsonBody } from "../http";
import { notice, reply } from "../notices";
import {
  claimScheduler,
  createUser,
  deleteSession,
  listUsers,
  login,
  normalizeEmail,
  passwordIsValid,
  pendingScheduler,
  type Role,
  SESSION_COOKIE,
  SESSION_SECONDS,
  sessionToken,
  sessionUser,
  updateUser,
} from ".";

/** Who is signed in, the password setup of an invited scheduler, login and logout. Registered before `requireSession`. */
export function authRoutes(app: Hono<AppEnv>) {
  app.get("/api/auth/context", async (context) => {
    context.header("Cache-Control", "no-store");

    if (context.env.DEV_DISABLE_ACCESS === "true")
      return context.json({
        accessEmail: context.get("accessEmail"),
        authenticated: true,
        needsPassword: false,
        user: { email: context.get("accessEmail"), role: "admin" as const },
      });

    const user = await sessionUser(context);
    const accessEmail = context.get("accessEmail");
    const matches = user?.email === accessEmail;

    return context.json({
      accessEmail,
      authenticated: matches,
      needsPassword: !matches && !!(await pendingScheduler(context.env.DB, accessEmail)),
      user: matches ? { email: user.email, role: user.role } : null,
    });
  });

  app.post("/api/auth/setup-password", async (context) => {
    if (context.env.DEV_DISABLE_ACCESS === "true" || context.req.header("Origin") !== new URL(context.req.url).origin)
      return reply(context, 403, notice("auth.forbidden"));

    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const { password } = parsed.body as { password?: unknown };

    if (typeof password !== "string" || !passwordIsValid(password))
      return reply(context, 422, notice("auth.invalid_password"));

    const email = context.get("accessEmail");
    const pending = await pendingScheduler(context.env.DB, email);
    const session = pending && (await claimScheduler(context.env.DB, pending.id, password));
    if (!session) return reply(context, 409, notice("auth.setup_unavailable"));

    return signedIn(context, session, { email, role: "scheduler" });
  });

  app.post("/api/auth/login", async (context) => {
    if (context.env.DEV_DISABLE_ACCESS === "true")
      return context.json({ user: { email: context.get("accessEmail"), role: "admin" as const } });

    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const body = parsed.body as { email?: unknown; password?: unknown };
    const accessEmail = context.get("accessEmail");

    // The account must be the one Access already verified.
    if (
      typeof body.email !== "string" ||
      normalizeEmail(body.email) !== accessEmail ||
      typeof body.password !== "string"
    )
      return reply(context, 401, notice("auth.invalid_credentials"));

    const result = await login(context.env.DB, accessEmail, body.password);
    if (!result.ok) return reply(context, 401, notice("auth.invalid_credentials"));

    return signedIn(context, result.session, { email: result.email, role: result.role });
  });

  app.post("/api/auth/logout", async (context) => {
    await deleteSession(context.env.DB, sessionToken(context.req.raw));
    deleteCookie(context, SESSION_COOKIE, { path: "/", secure: true });
    return context.body(null, 204);
  });
}

/** The signed-in application account must belong to the Access identity of the request. */
export async function requireSession(context: Context<AppEnv>, next: () => Promise<void>) {
  if (context.env.DEV_DISABLE_ACCESS === "true") {
    context.set("userId", "dev");
    context.set("user", context.get("accessEmail"));
    context.set("role", "admin");
    return next();
  }

  const user = await sessionUser(context);
  if (!user || user.email !== context.get("accessEmail")) return reply(context, 401, notice("auth.login_required"));

  context.set("userId", user.id);
  context.set("user", user.email);
  context.set("role", user.role);
  await next();
}

/** The current user and user management. */
export function accountRoutes(app: Hono<AppEnv>) {
  app.get("/api/auth/me", (context) =>
    context.json({
      user: { email: context.get("user"), role: context.get("role") },
    }),
  );

  app.get("/api/users", adminOnly, async (context) => context.json({ users: await listUsers(context.env.DB) }));

  app.post("/api/users", adminOnly, async (context) => {
    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const result = await createUser(context.env.DB, parsed.body, context.get("user"));
    return result.ok ? context.json({ id: result.id }, 201) : reply(context, result.status, result.notice);
  });

  app.patch("/api/users/:id", adminOnly, async (context) => {
    const parsed = await jsonBody(context);
    if ("error" in parsed) return reply(context, parsed.status, parsed.error);

    const result = await updateUser(context.env.DB, context.req.param("id") ?? "", parsed.body);

    return result.ok ? context.body(null, 204) : reply(context, result.status, result.notice);
  });
}

function signedIn(
  context: Context<AppEnv>,
  session: { token: string; expires: Date },
  user: { email: string; role: Role },
) {
  context.header("Cache-Control", "no-store");

  setCookie(context, SESSION_COOKIE, session.token, {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: SESSION_SECONDS,
    expires: session.expires,
  });

  return context.json({ user });
}
