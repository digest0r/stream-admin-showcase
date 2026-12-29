/** HTTP helpers shared by every module's routes. */
import type { Context } from "hono";
import type { AppEnv } from "./env";
import { type Notice, notice, reply } from "./notices";

type Parsed = { body: Record<string, unknown> } | { error: Notice; status: 400 | 413 };

export const MAX_JSON_BYTES = 32 * 1024;

export async function jsonBody(context: {
  req: { header(name: string): string | undefined; json: <T>() => Promise<T> };
}): Promise<Parsed> {
  const contentLength = Number(context.req.header("Content-Length") ?? "0");

  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BYTES)
    return { error: notice("http.too_large"), status: 413 };

  try {
    const body = await context.req.json<Record<string, unknown>>();

    if (!body || typeof body !== "object" || Array.isArray(body))
      return { error: notice("http.bad_json"), status: 400 };

    return { body };
  } catch {
    return { error: notice("http.bad_json"), status: 400 };
  }
}

/** Lets only admins through; schedulers get 403. */
export const adminOnly = async (context: Context<AppEnv>, next: () => Promise<void>) => {
  if (context.get("role") !== "admin") return reply(context, 403, notice("auth.forbidden"));

  await next();
};
