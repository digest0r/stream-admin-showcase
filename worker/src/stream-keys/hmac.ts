const encoder = new TextEncoder();

/** Signature of `timestamp \n nonce \n body`, as the public form sends it (hex, lowercase). */
export function intakeSignedPayload(timestamp: string, nonce: string, body: string): Uint8Array {
  return encoder.encode(`${timestamp}\n${nonce}\n${body}`);
}

export async function signIntake(secret: string, timestamp: string, nonce: string, body: string): Promise<string> {
  const key = await hmacKey(encoder.encode(secret), ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, intakeSignedPayload(timestamp, nonce, body)));
}

/** Constant-time check (WebCrypto verify). */
export async function verifyIntake(
  secret: string,
  timestamp: string,
  nonce: string,
  body: string,
  signature: string,
): Promise<boolean> {
  const bytes = fromHex(signature.toLowerCase());
  if (!bytes) return false;

  const key = await hmacKey(encoder.encode(secret), ["verify"]);
  return crypto.subtle.verify("HMAC", key, bytes, intakeSignedPayload(timestamp, nonce, body));
}

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/.test(hex)) return null;

  return Uint8Array.from(hex.match(/../g)!, (pair) => Number.parseInt(pair, 16));
}

async function hmacKey(secret: Uint8Array, usages: ("sign" | "verify")[]): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, usages);
}
