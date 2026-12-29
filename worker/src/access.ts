import type { Context } from "hono";
import { createRemoteJWKSet, type JWTPayload, jwtVerify } from "jose";
import { normalizeEmail } from "./accounts";
import type { AppEnv, Bindings } from "./env";
import { notice, reply } from "./notices";

const jwksByTeamDomain = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export async function verifyAccess(request: Request, env: Bindings): Promise<{ email: string } | null> {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");

  if (!token) {
    console.error("Access verification failed: no Cf-Access-Jwt-Assertion header");
    return null;
  }

  if (!env.ACCESS_AUDIENCE || !env.ACCESS_TEAM_DOMAIN) return null;

  try {
    const teamDomain = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, "");

    const { payload } = await jwtVerify(token, jwksFor(teamDomain), {
      issuer: teamDomain,
      audience: env.ACCESS_AUDIENCE,
    });

    const email = emailFrom(payload);
    return email ? { email } : null;
  } catch (error) {
    // Reason only (e.g. ERR_JWT_CLAIM_VALIDATION_FAILED: aud), never the token.
    const { code, claim, name, message } = error as { code?: string; claim?: string; name?: string; message?: string };

    console.error(
      `Access verification failed: ${code ?? "unknown"}${claim ? ` (${claim})` : ""} [${name}: ${message}]`,
    );

    return null;
  }
}

/**
 * Every /api request carries a verified Cloudflare Access identity (the dev flag skips it), and a state-changing request
 * must come from the dashboard's own origin.
 */
export async function requireAccess(context: Context<AppEnv>, next: () => Promise<void>) {
  if (context.env.DEV_DISABLE_ACCESS === "true") {
    context.set("accessEmail", "dev@localhost");
  } else {
    if (!context.env.ACCESS_AUDIENCE || !context.env.ACCESS_TEAM_DOMAIN) {
      return reply(context, 500, notice("http.access_unconfigured"));
    }

    const user = await verifyAccess(context.req.raw, context.env);
    if (!user) return reply(context, 401, notice("http.auth_required"));

    context.set("accessEmail", normalizeEmail(user.email));

    if (!["GET", "HEAD", "OPTIONS"].includes(context.req.method)) {
      const origin = context.req.header("Origin");
      if (origin && origin !== new URL(context.req.url).origin) return reply(context, 403, notice("auth.forbidden"));
    }
  }

  await next();
}

function jwksFor(teamDomain: string) {
  let jwks = jwksByTeamDomain.get(teamDomain);

  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${teamDomain.replace(/\/$/, "")}/cdn-cgi/access/certs`));
    jwksByTeamDomain.set(teamDomain, jwks);
  }

  return jwks;
}

function emailFrom(payload: JWTPayload): string | null {
  return typeof payload.email === "string" && payload.email.length > 0 ? payload.email : null;
}
