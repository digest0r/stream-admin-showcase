import { encryptSecret } from "../crypto";
import type { Bindings } from "../env";
import { keyHint } from "./hint";
import type { Network } from "./rules/networks";
import { aadFor, keyHmac } from "./secret";

export type KeySource = "form" | "admin";
export type KeyStatus = "active" | "disabled" | "used" | "purged";

export type KeyInput = { date: string; network: Network; key: string; eventUrl: string; account: string };

export type StreamKeyRow = {
  id: string;
  date: string;
  network: Network;
  keyHint: string;
  eventUrl: string;
  account: string;
  source: KeySource;
  status: KeyStatus;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
};

type DbRow = {
  id: string;
  date: string;
  network: Network;
  key_hint: string;
  event_url: string;
  account: string;
  source: KeySource;
  status: KeyStatus;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
};

export type InsertResult =
  | { ok: true; row: StreamKeyRow; created: true }
  | { ok: true; row: StreamKeyRow; created: false }
  | { ok: false; reason: "duplicate" | "config" };

export type UpdateResult =
  | { ok: true; row: StreamKeyRow }
  | { ok: false; reason: "not_found" | "locked" | "duplicate" | "config" };

export type KeyPatch = Partial<KeyInput> & { status?: "active" | "disabled" };

const COLUMNS = "id, date, network, key_hint, event_url, account, source, status, created_at, updated_at, updated_by";

export async function insertKey(
  env: Bindings,
  input: KeyInput,
  meta: { source: KeySource; submissionId?: string | null; updatedBy?: string | null },
): Promise<InsertResult> {
  const submissionId = meta.submissionId ?? null;

  if (submissionId) {
    const existing = await getBySubmissionId(env.DB, submissionId);
    if (existing) return { ok: true, row: existing, created: false };
  }

  const id = crypto.randomUUID();
  let hmac: string;
  let encrypted: Awaited<ReturnType<typeof encryptSecret>>;

  try {
    hmac = await keyHmac(env.MASTER_KEY, input);
    encrypted = await encryptSecret(input.key, env.MASTER_KEY, aadFor(id));
  } catch {
    return { ok: false, reason: "config" };
  }

  try {
    await env.DB.prepare(
      `INSERT INTO stream_keys (id, date, network, key_ciphertext, key_iv, key_hmac, key_hint, event_url, account, source, submission_id, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        input.date,
        input.network,
        encrypted.ciphertext,
        encrypted.iv,
        hmac,
        keyHint(input.key),
        input.eventUrl,
        input.account,
        meta.source,
        submissionId,
        meta.updatedBy ?? null,
      )
      .run();
  } catch (error) {
    const message = error instanceof Error ? error.message : "";

    if (message.includes("UNIQUE") && message.includes("submission_id") && submissionId) {
      // Two concurrent retries of the same submission: return the winner.
      const existing = await getBySubmissionId(env.DB, submissionId);

      if (existing) return { ok: true, row: existing, created: false };
    }

    if (message.includes("UNIQUE")) return { ok: false, reason: "duplicate" };

    throw error;
  }

  return { ok: true, row: (await getById(env.DB, id))!, created: true };
}

export async function getById(db: D1Database, id: string): Promise<StreamKeyRow | null> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM stream_keys WHERE id = ?`).bind(id).first<DbRow>();
  return row ? toRow(row) : null;
}

export async function listKeys(db: D1Database, filter: { date?: string; from?: string }): Promise<StreamKeyRow[]> {
  const where: string[] = [];
  const binds: string[] = [];

  if (filter.date) {
    where.push("date = ?");
    binds.push(filter.date);
  }

  if (filter.from) {
    where.push("date >= ?");
    binds.push(filter.from);
  }

  const sql = `SELECT ${COLUMNS} FROM stream_keys ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY date ASC, created_at ASC LIMIT 500`;

  const result = await db
    .prepare(sql)
    .bind(...binds)
    .all<DbRow>();

  return result.results.map(toRow);
}

/** How many keys each day of a month had, per network, whatever their status: one grouped read for History. */
export async function countKeysInMonth(
  db: D1Database,
  month: string,
): Promise<{ date: string; network: string; count: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT date, network, count(*) AS count FROM stream_keys
       WHERE date BETWEEN ? AND ? GROUP BY date, network ORDER BY date, network`,
    )
    .bind(`${month}-01`, `${month}-31`)
    .all<{ date: string; network: string; count: number }>();

  return results;
}

export async function deleteKey(db: D1Database, id: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM stream_keys WHERE id = ?").bind(id).run();
  return result.meta.changes > 0;
}

/** Applies a validated patch. `key` (plain text) is re-encrypted when present; used/purged rows are read-only. */
export async function updateKey(env: Bindings, id: string, patch: KeyPatch, updatedBy: string): Promise<UpdateResult> {
  const current = await env.DB.prepare(
    "SELECT id, date, network, key_hmac, key_hint, status FROM stream_keys WHERE id = ?",
  )
    .bind(id)
    .first<{ id: string; date: string; network: Network; key_hmac: string; key_hint: string; status: KeyStatus }>();

  if (!current) return { ok: false, reason: "not_found" };

  if (current.status === "used" || current.status === "purged") return { ok: false, reason: "locked" };

  const date = patch.date ?? current.date;
  const network = patch.network ?? current.network;
  let hmac = current.key_hmac;
  let hint = current.key_hint;
  let ciphertext: string | undefined;
  let iv: string | undefined;

  if (patch.key !== undefined) {
    try {
      hmac = await keyHmac(env.MASTER_KEY, { date, network, key: patch.key });
      const encrypted = await encryptSecret(patch.key, env.MASTER_KEY, aadFor(id));
      ciphertext = encrypted.ciphertext;
      iv = encrypted.iv;
    } catch {
      return { ok: false, reason: "config" };
    }

    hint = keyHint(patch.key);
  }

  const sets: string[] = [
    "date = ?",
    "network = ?",
    "key_hmac = ?",
    "key_hint = ?",
    "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
    "updated_by = ?",
  ];

  const binds: (string | null)[] = [date, network, hmac, hint, updatedBy];

  if (ciphertext !== undefined && iv !== undefined) {
    sets.push("key_ciphertext = ?", "key_iv = ?");
    binds.push(ciphertext, iv);
  }

  if (patch.eventUrl !== undefined) {
    sets.push("event_url = ?");
    binds.push(patch.eventUrl);
  }

  if (patch.account !== undefined) {
    sets.push("account = ?");
    binds.push(patch.account);
  }

  if (patch.status !== undefined) {
    sets.push("status = ?");
    binds.push(patch.status);
  }

  try {
    await env.DB.prepare(`UPDATE stream_keys SET ${sets.join(", ")} WHERE id = ?`)
      .bind(...binds, id)
      .run();
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE")) return { ok: false, reason: "duplicate" };

    throw error;
  }

  return { ok: true, row: (await getById(env.DB, id))! };
}

function toRow(row: DbRow): StreamKeyRow {
  return {
    id: row.id,
    date: row.date,
    network: row.network,
    keyHint: row.key_hint,
    eventUrl: row.event_url,
    account: row.account,
    source: row.source,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

async function getBySubmissionId(db: D1Database, submissionId: string): Promise<StreamKeyRow | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM stream_keys WHERE submission_id = ?`)
    .bind(submissionId)
    .first<DbRow>();

  return row ? toRow(row) : null;
}
