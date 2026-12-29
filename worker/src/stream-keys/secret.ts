/** The stored key itself: encryption context, the duplicate-detection HMAC, and decryption on request. */
import { decryptSecret, encryptionKey } from "../crypto";
import type { Bindings } from "../env";
import type { Network } from "./rules/networks";

export let cachedHmacKey: { masterKey: string; key: Promise<CryptoKey> } | null = null;

export const aadFor = (id: string) => `stream_key:${id}`;

/** Duplicate detection without storing the key in plain text: HMAC under a key derived from MASTER_KEY. */
export async function keyHmac(
  masterKey: string | undefined,
  input: { date: string; network: Network; key: string },
): Promise<string> {
  const key = await hmacKey(masterKey);

  // The network is part of the message: the same string on two networks is not a duplicate.
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${input.network}\n${input.key}`));

  return [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Decrypt one key for the restream or an explicit admin reveal. Purged keys have no ciphertext. */
export async function decryptKey(env: Bindings, id: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT key_ciphertext, key_iv FROM stream_keys WHERE id = ?")
    .bind(id)
    .first<{ key_ciphertext: string | null; key_iv: string | null }>();

  if (!row?.key_ciphertext || !row.key_iv) return null;

  return decryptSecret(row.key_ciphertext, row.key_iv, env.MASTER_KEY, aadFor(id));
}

/** The HMAC key derived from MASTER_KEY, kept for the isolate's life like the AES key in `crypto.ts`. */
export async function hmacKey(masterKey: string | undefined): Promise<CryptoKey> {
  // Reuse the AES key material check, then derive a separate HMAC key from the same master key.
  await encryptionKey(masterKey);

  const master = masterKey as string;
  if (cachedHmacKey?.masterKey === master) return cachedHmacKey.key;

  const key = (async () => {
    const raw = Uint8Array.from(atob(master), (character) => character.charCodeAt(0));
    const base = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const derived = await crypto.subtle.sign("HMAC", base, new TextEncoder().encode("stream-keys.hmac.v1"));
    return crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  })();

  const entry = { masterKey: master, key };
  cachedHmacKey = entry;

  key.catch(() => {
    if (cachedHmacKey === entry) cachedHmacKey = null;
  });

  return key;
}
