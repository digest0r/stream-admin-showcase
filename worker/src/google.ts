/** Google with a service account: reading the playlist sheet and archiving run logs to Drive. */
import { getSecret } from "./config";
import type { Bindings } from "./env";

type ServiceAccount = { client_email: string; private_key: string };

const TOKEN_URL = "https://oauth2.googleapis.com/token";

/** Access token for one scope. Cached per isolate for a few minutes so a tick makes at most one token call. */
const cache = new Map<string, { token: string; until: number }>();

export const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";

export function parseServiceAccount(json: string): ServiceAccount {
  const parsed = JSON.parse(json) as Partial<ServiceAccount>;

  if (!parsed.client_email || !parsed.private_key)
    throw new Error("The service account JSON needs client_email and private_key");

  return { client_email: parsed.client_email, private_key: parsed.private_key };
}

export async function googleToken(env: Bindings, scope: string): Promise<string> {
  const hit = cache.get(scope);
  if (hit && hit.until > Date.now()) return hit.token;

  const raw = await getSecret(env, "google.service_account");
  if (!raw) throw new Error("Google service account is not set in Settings");

  const data = await exchangeJwt<{ access_token: string; expires_in: number }>(parseServiceAccount(raw), { scope });
  cache.set(scope, { token: data.access_token, until: Date.now() + (data.expires_in - 120) * 1000 });
  return data.access_token;
}

export async function fetchSheetRows(env: Bindings, sheetId: string, sheetName: string): Promise<string[][]> {
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(sheetName)}`,
    {
      headers: { Authorization: `Bearer ${await googleToken(env, SHEETS_SCOPE)}` },
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!response.ok) throw new Error(`Playlist sheet request failed (${response.status})`);

  return ((await response.json()) as { values?: string[][] }).values ?? [];
}

export const createDriveFolder = (env: Bindings, parentId: string, name: string) =>
  driveCreate(env, { name, mimeType: "application/vnd.google-apps.folder", parents: [parentId] });

export const uploadDriveJson = (env: Bindings, parentId: string, name: string, json: unknown) =>
  driveCreate(env, { name, parents: [parentId] }, { mime: "application/json", body: JSON.stringify(json, null, 2) });

const b64url = (input: ArrayBuffer | string) => {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};

/** Signs a service-account JWT with `claims` and trades it for a token at Google's token endpoint. */
async function exchangeJwt<T>(account: ServiceAccount, claims: Record<string, string>): Promise<T> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: await signJwt(account, claims),
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) throw new Error(`Google token request failed (${response.status})`);

  return (await response.json()) as T;
}

async function signJwt(account: ServiceAccount, claims: Record<string, string>): Promise<string> {
  const pem = account.private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");

  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const now = Math.floor(Date.now() / 1000);
  const payload = { ...claims, iss: account.client_email, aud: TOKEN_URL, iat: now, exp: now + 3300 };
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(payload))}`;
  return `${unsigned}.${b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)))}`;
}

async function driveCreate(
  env: Bindings,
  metadata: Record<string, unknown>,
  content?: { mime: string; body: string },
): Promise<string> {
  const token = await googleToken(env, DRIVE_SCOPE);
  let response: Response;

  if (!content) {
    response = await fetch("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(metadata),
      signal: AbortSignal.timeout(15_000),
    });
  } else {
    const boundary = `b${crypto.randomUUID().replaceAll("-", "")}`;
    const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${content.mime}\r\n\r\n`;
    const body = await new Blob([head, content.body, `\r\n--${boundary}--`]).arrayBuffer();

    response = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
        body,
        signal: AbortSignal.timeout(60_000),
      },
    );
  }

  if (!response.ok) throw new Error(`Drive request failed (${response.status})`);

  return ((await response.json()) as { id: string }).id;
}
