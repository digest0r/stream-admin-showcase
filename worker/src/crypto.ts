const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The imported AES key, kept for the isolate's life: importing it on every decrypt costs CPU on each tick. Keyed by the
 * master key string, so a rotated MASTER_KEY is imported afresh; a failed import is not kept.
 */
let cachedKey: { masterKey: string; key: Promise<CryptoKey> } | null = null;

export async function encryptionKey(masterKey: string | undefined): Promise<CryptoKey> {
  if (!masterKey) throw new Error("MASTER_KEY is not configured");

  if (cachedKey?.masterKey === masterKey) return cachedKey.key;

  const raw = base64ToBytes(masterKey);
  if (raw.byteLength !== 32) throw new Error("MASTER_KEY must be a base64-encoded 32-byte key");

  const key = crypto.subtle.importKey("raw", toArrayBuffer(raw), "AES-GCM", false, ["encrypt", "decrypt"]);
  const entry = { masterKey, key };
  cachedKey = entry;

  key.catch(() => {
    if (cachedKey === entry) cachedKey = null;
  });

  return key;
}

export async function encryptSecret(value: string, masterKey: string | undefined, aad: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(masterKey);

  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(aad) },
    key,
    encoder.encode(value),
  );

  return { ciphertext: bytesToBase64(new Uint8Array(ciphertext)), iv: bytesToBase64(iv) };
}

export async function decryptSecret(
  ciphertext: string,
  iv: string,
  masterKey: string | undefined,
  aad: string,
): Promise<string> {
  const key = await encryptionKey(masterKey);

  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(base64ToBytes(iv)), additionalData: encoder.encode(aad) },
    key,
    toArrayBuffer(base64ToBytes(ciphertext)),
  );

  return decoder.decode(plaintext);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
