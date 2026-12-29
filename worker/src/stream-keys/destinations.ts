/** A day's keys as restream outputs: the output URL with the key, never logged. */
import { decryptSecret } from "../crypto";
import type { Bindings } from "../env";
import { isFullRtmpUrl } from "./rules/key";
import { aadFor } from "./secret";

/** Where one key streams to. `dst` contains the stream key: never log it. */
export type Destination = { keyId: string; dst: string; label: string; previewUrl: string };

/** Server base URL + key, except a full RTMP URL, which is used as it is. */
export function buildOutputUrl(baseUrl: string, key: string): string {
  if (isFullRtmpUrl(key)) return key;

  return `${baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`}${key}`;
}

/**
 * The restream outputs for a date: one per `active` or `used` key, in submission order. A `used` key is already in
 * the restream and must stay there. Keys without ciphertext or without a known network come back as `unreadable`.
 */
export async function destinationsFor(
  env: Bindings,
  date: string,
): Promise<{ destinations: Destination[]; unreadable: { network: string; account: string }[] }> {
  const { results } = await env.DB.prepare(
    `SELECT k.id, k.network, k.account, k.event_url, k.key_ciphertext, k.key_iv, n.rtmp_base_url
     FROM stream_keys k LEFT JOIN networks n ON n.id = k.network
     WHERE k.date = ? AND k.status IN ('active', 'used') ORDER BY k.created_at`,
  )
    .bind(date)
    .all<{
      id: string;
      network: string;
      account: string;
      event_url: string;
      key_ciphertext: string | null;
      key_iv: string | null;
      rtmp_base_url: string | null;
    }>();

  const destinations: Destination[] = [];
  const unreadable: { network: string; account: string }[] = [];

  for (const row of results) {
    if (!row.key_ciphertext || !row.key_iv || row.rtmp_base_url === null) {
      unreadable.push({ network: row.network, account: row.account });
      continue;
    }

    const plain = await decryptSecret(row.key_ciphertext, row.key_iv, env.MASTER_KEY, aadFor(row.id));

    destinations.push({
      keyId: row.id,
      dst: buildOutputUrl(row.rtmp_base_url, plain),
      label: `${row.network} ${row.account}`,
      previewUrl: row.event_url,
    });
  }

  return { destinations, unreadable };
}
