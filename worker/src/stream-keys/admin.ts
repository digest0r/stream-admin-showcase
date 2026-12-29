import type { Context } from "hono";
import { readConfig } from "../config";
import type { AppEnv } from "../env";
import { zonedParts } from "../events/day";
import { notice, reply } from "../notices";
import { validateAccount } from "./rules/account";
import { validateEventUrl } from "./rules/event-url";
import { validateKey } from "./rules/key";
import { isNetwork, type Network } from "./rules/networks";
import { decryptKey } from "./secret";
import { deleteKey, getById, insertKey, type KeyPatch, listKeys, updateKey } from "./store";

type Ctx = Context<AppEnv>;

type Fields = {
  date?: string;
  network?: Network;
  key?: string;
  eventUrl?: string;
  account?: string;
  status?: "active" | "disabled";
};

type Parsed = { ok: true; value: Fields } | { ok: false; fieldErrors: Record<string, string> };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Any real calendar date: the dashboard may plan further ahead than the public form's 7-day window. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;

  const match = ISO_DATE.exec(value);
  if (!match) return false;

  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  return date.getUTCFullYear() === +match[1] && date.getUTCMonth() === +match[2] - 1 && date.getUTCDate() === +match[3];
}

export async function handleList(context: Ctx) {
  const { schedule } = await readConfig(context.env.DB);
  const { timeZone } = schedule;

  // "Today" is the stream's date in its time zone, never the browser's.
  const today = zonedParts(Date.now(), timeZone).date;

  // Schedulers read today's keys only, whatever date they ask for.
  if (context.get("role") === "scheduler") {
    const asked = context.req.query("date");
    const keys = asked === undefined || asked === today ? await listKeys(context.env.DB, { date: today }) : [];

    return context.json({
      timeZone,
      today,
      keys: keys.map(({ id, date: keyDate, network, keyHint, eventUrl, account, status, createdAt }) => ({
        id,
        date: keyDate,
        network,
        keyHint,
        eventUrl,
        account,
        status,
        createdAt,
      })),
    });
  }

  const date = context.req.query("date");
  const fromQuery = context.req.query("from");
  const from = fromQuery === "today" ? today : fromQuery;

  if ((date !== undefined && !isIsoDate(date)) || (from !== undefined && !isIsoDate(from)))
    return reply(context, 422, notice("http.invalid_date"));

  return context.json({ timeZone, today, keys: await listKeys(context.env.DB, { date, from }) });
}

export async function handleReveal(context: Ctx) {
  context.header("Cache-Control", "no-store");
  const key = await decryptKey(context.env, context.req.param("id") as string);
  if (key === null) return reply(context, 404, notice("keys.unavailable"));

  return context.json({ key });
}

export async function handleCreate(context: Ctx) {
  const body = await readBody(context);
  if (!body) return reply(context, 400, notice("http.bad_json"));

  const parsed = parseFields(body, null, true);
  if (!parsed.ok) return context.json({ error: "invalid", fieldErrors: parsed.fieldErrors }, 422);

  const input = {
    date: parsed.value.date!,
    network: parsed.value.network!,
    key: parsed.value.key!,
    eventUrl: parsed.value.eventUrl!,
    account: parsed.value.account!,
  };

  const result = await insertKey(context.env, input, { source: "admin", updatedBy: context.get("user") });

  if (!result.ok)
    return result.reason === "duplicate"
      ? context.json({ error: "duplicate" }, 409)
      : reply(context, 500, notice("config.master_key"));

  return context.json({ key: result.row }, 201);
}

export async function handleUpdate(context: Ctx) {
  const id = context.req.param("id") as string;
  const current = await getById(context.env.DB, id);
  if (!current) return reply(context, 404, notice("http.not_found"));

  const body = await readBody(context);
  if (!body) return reply(context, 400, notice("http.bad_json"));

  const parsed = parseFields(body, current.network, false);
  if (!parsed.ok) return context.json({ error: "invalid", fieldErrors: parsed.fieldErrors }, 422);

  const result = await updateKey(context.env, id, parsed.value as KeyPatch, context.get("user"));
  if (result.ok) return context.json({ key: result.row });

  if (result.reason === "not_found") return reply(context, 404, notice("http.not_found"));

  if (result.reason === "locked") return reply(context, 409, notice("keys.locked"));

  if (result.reason === "duplicate") return context.json({ error: "duplicate" }, 409);

  return reply(context, 500, notice("config.master_key"));
}

export async function handleDelete(context: Ctx) {
  return (await deleteKey(context.env.DB, context.req.param("id") as string))
    ? context.body(null, 204)
    : reply(context, 404, notice("http.not_found"));
}

/** Validates whichever fields are present. For creation, pass `requireAll`. */
function parseFields(body: Record<string, unknown>, existingNetwork: Network | null, requireAll: boolean): Parsed {
  const errors: Record<string, string> = {};
  const out: Fields = {};
  const has = (name: string) => body[name] !== undefined;
  const str = (name: string) => (typeof body[name] === "string" ? (body[name] as string) : "");

  if (requireAll || has("date")) {
    if (isIsoDate(body.date)) out.date = body.date;
    else errors.date = "date_invalid";
  }

  const networkGiven = requireAll || has("network");

  if (networkGiven) {
    if (isNetwork(body.network)) out.network = body.network;
    else errors.network = "network_required";
  }

  const network = out.network ?? existingNetwork;

  // Changing the network re-validates the key against it, so the key must be sent again.
  const keyRequired = requireAll || (networkGiven && out.network !== existingNetwork);

  if (keyRequired || has("key")) {
    if (!network) errors.key ??= "network_required";
    else {
      const key = validateKey(network, str("key"));

      if (key.ok) out.key = key.value;
      else errors.key = key.error;
    }
  }

  if (requireAll || has("eventUrl")) {
    const url = validateEventUrl(str("eventUrl"));

    if (url.ok) out.eventUrl = url.value;
    else errors.eventUrl = url.error;
  }

  if (requireAll || has("account")) {
    const account = validateAccount(str("account"));

    if (account.ok) out.account = account.value;
    else errors.account = account.error;
  }

  if (has("status")) {
    if (body.status === "active" || body.status === "disabled") out.status = body.status;
    else errors.status = "status_invalid";
  }

  return Object.keys(errors).length ? { ok: false, fieldErrors: errors } : { ok: true, value: out };
}

async function readBody(context: Ctx): Promise<Record<string, unknown> | null> {
  if (Number(context.req.header("Content-Length") ?? "0") > 32 * 1024) return null;

  try {
    const value = await context.req.json();

    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
