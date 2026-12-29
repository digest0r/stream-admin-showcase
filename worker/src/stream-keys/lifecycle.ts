/** What happens to a day's keys around its stream: frozen as `used`, then purged. */
/** Freezes the given `active` keys of a date into the day's restream: they become `used` and read-only. */
export async function markUsed(db: D1Database, date: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;

  const result = await db
    .prepare(
      `UPDATE stream_keys SET status = 'used', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE date = ? AND status = 'active' AND id IN (SELECT value FROM json_each(?))`,
    )
    .bind(date, JSON.stringify(ids))
    .run();

  return result.meta.changes;
}

/** Forgets every key of a date after the stream, disabled ones included. Returns how many were purged. */
export async function purgeDate(db: D1Database, date: string): Promise<number> {
  const result = await db
    .prepare(
      `UPDATE stream_keys SET status = 'purged', key_ciphertext = NULL, key_iv = NULL,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE date = ? AND status != 'purged'`,
    )
    .bind(date)
    .run();

  return result.meta.changes;
}
