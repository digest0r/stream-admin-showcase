import type { Context } from "hono";
import { readConfig } from "../config";
import type { Bindings } from "../env";
import { verifyIntake } from "./hmac";
import { type FieldName, validateSubmission } from "./rules";
import { insertKey } from "./store";

export const MAX_INTAKE_BYTES = 16 * 1024;
const CLOCK_WINDOW_SECONDS = 5 * 60;
const NONCE_TTL_SECONDS = 10 * 60;
const SUBMISSION_ID = /^[A-Za-z0-9-]{8,64}$/;
const NONCE = /^[A-Za-z0-9_-]{8,128}$/;

const unauthorized = (context: Context) => context.json({ error: "unauthorized" }, 401);

/** POST /v1/stream-keys, called by the public form's server. Never logs keys or the body. */
export async function handleIntake(context: Context<{ Bindings: Bindings }>) {
  const env = context.env;
  if (context.req.method !== "POST") return context.json({ error: "method_not_allowed" }, 405);

  if (!env.INTAKE_SECRET) return context.json({ error: "intake_not_configured" }, 503);

  const timestamp = context.req.header("X-Intake-Timestamp") ?? "";
  const nonce = context.req.header("X-Intake-Nonce") ?? "";
  const signature = context.req.header("X-Intake-Signature") ?? "";
  if (!/^\d{9,12}$/.test(timestamp) || !NONCE.test(nonce) || !signature) return unauthorized(context);

  const body = await readLimitedBody(context.req.raw);
  if (body === null) return context.json({ error: "payload_too_large" }, 413);

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > CLOCK_WINDOW_SECONDS) return unauthorized(context);

  if (!(await verifyIntake(env.INTAKE_SECRET, timestamp, nonce, body, signature))) return unauthorized(context);

  // Replay protection. Only authenticated requests reach this point, so the table cannot be filled by strangers.
  await env.DB.prepare("DELETE FROM intake_nonces WHERE seen_at < ?")
    .bind(now - NONCE_TTL_SECONDS)
    .run();

  try {
    await env.DB.prepare("INSERT INTO intake_nonces (nonce, seen_at) VALUES (?, ?)").bind(nonce, now).run();
  } catch {
    return unauthorized(context);
  }

  let parsed: Record<string, unknown>;

  try {
    const value = JSON.parse(body);
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("not an object");

    parsed = value as Record<string, unknown>;
  } catch {
    return context.json({ error: "invalid_json" }, 400);
  }

  const submissionId = parsed.submissionId;

  if (typeof submissionId !== "string" || !SUBMISSION_ID.test(submissionId)) {
    return context.json({ error: "invalid", fieldErrors: { submissionId: "submission_id_invalid" } }, 422);
  }

  const text = (name: FieldName) => (typeof parsed[name] === "string" ? (parsed[name] as string) : "");

  // The date is checked against the stream's own "today", in its configured time zone.
  const { timeZone } = (await readConfig(env.DB)).schedule;

  const fields = ["date", "network", "key", "eventUrl", "account"] as const;
  const input = Object.fromEntries(fields.map((name) => [name, text(name)])) as Record<FieldName, string>;
  const result = validateSubmission(input, new Date(), timeZone);
  if (!result.ok) return context.json({ error: "invalid", fieldErrors: result.errors }, 422);

  const inserted = await insertKey(env, result.data, { source: "form", submissionId });

  if (!inserted.ok) {
    if (inserted.reason === "duplicate") return context.json({ error: "duplicate" }, 409);

    return context.json({ error: "server_error" }, 500);
  }

  return context.json({ id: inserted.row.id, keyHint: inserted.row.keyHint }, inserted.created ? 201 : 200);
}

async function readLimitedBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_INTAKE_BYTES) return null;

  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > MAX_INTAKE_BYTES) return null;

  return new TextDecoder().decode(buffer);
}
