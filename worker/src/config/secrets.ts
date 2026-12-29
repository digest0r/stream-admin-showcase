/** Encrypted secrets: the names, their rules, reading and writing them. Values never leave in a response. */

import { decryptSecret, encryptSecret } from "../crypto";
import type { Bindings } from "../env";
import { failure, type Notice, notice } from "../notices";
import { restreamBackend } from "../restream/backends";

export type SecretName = keyof typeof SECRETS;

export type RequiredSecrets<N extends SecretName> =
  | { ok: true; values: Record<N, string> }
  | { ok: false; status: 422; error: string; notice: Notice };

const SECRETS = {
  "hetzner.api_token": { label: "Hetzner API token", hint: true },
  "cloudflare.tunnel_token": { label: "Cloudflare tunnel token", hint: true },
  "media.password": { label: "Media server password", hint: false },
  "google.service_account": { label: "Google service account", hint: false },
  "alerts.telegram_token": { label: "Telegram bot token", hint: false },
  "alerts.slack_webhook": { label: "Slack incoming webhook", hint: false },
} as const;

export const isSecretName = (name: string): name is SecretName => Object.hasOwn(SECRETS, name);

/** Secret value, or null when it is not set or cannot be decrypted (a wrong MASTER_KEY is logged, never thrown). */
export async function getSecret(env: Bindings, name: SecretName): Promise<string | null> {
  return (await readSecretState(env, name)).value;
}

/** All the named secrets, or one error naming every missing one in the words the Setup screen uses. */
export async function requireSecrets<N extends SecretName>(env: Bindings, ...names: N[]): Promise<RequiredSecrets<N>> {
  const states = await Promise.all(names.map((name) => readSecretState(env, name)));

  if (states.some((state) => state.unreadable)) {
    return failure(422, notice("config.unreadable"));
  }

  const missing = names.filter((_, index) => !states[index]?.value);

  if (missing.length) {
    const labels = missing.map((name) => SECRETS[name].label).join(", ");
    return failure(422, notice("config.missing", { names: labels, secrets: missing.join(",") }));
  }

  return {
    ok: true,
    values: Object.fromEntries(names.map((name, index) => [name, states[index]?.value])) as Record<N, string>,
  };
}

export async function writeSecret(
  env: Bindings,
  name: string,
  value: string,
  updatedBy: string | null,
): Promise<{ notice?: Notice; status?: 422 | 500 }> {
  if (!isSecretName(name)) return { notice: notice("config.unknown_secret", { name }), status: 422 };

  const invalid = validateSecret(name, value);
  if (invalid) return { notice: notice("config.invalid_secret", { name, detail: invalid }), status: 422 };

  let encrypted: Awaited<ReturnType<typeof encryptSecret>>;

  try {
    encrypted = await encryptSecret(value, env.MASTER_KEY, name);
  } catch {
    return { notice: notice("config.master_key"), status: 500 };
  }

  const last4 = SECRETS[name].hint && value.length >= 16 ? value.slice(-4) : "";

  await env.DB.prepare(
    `INSERT INTO secrets (name, ciphertext, iv, last4, updated_at, updated_by)
     VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)
     ON CONFLICT(name) DO UPDATE SET ciphertext = excluded.ciphertext, iv = excluded.iv, last4 = excluded.last4,
       updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(name, encrypted.ciphertext, encrypted.iv, last4, updatedBy)
    .run();

  return {};
}

export async function clearSecret(env: Bindings, name: string): Promise<Notice | null> {
  if (!isSecretName(name)) return notice("config.unknown_secret", { name });

  await env.DB.prepare("DELETE FROM secrets WHERE name = ?").bind(name).run();
  return null;
}

export async function readSecretMetadata(db: D1Database) {
  const rows = await db
    .prepare("SELECT name, last4, updated_at FROM secrets ORDER BY name")
    .all<{ name: string; last4: string; updated_at: string }>();

  return rows.results.map((row) => ({
    name: row.name,
    hint: row.last4 ? `ends …${row.last4}` : "set",
    updatedAt: row.updated_at,
  }));
}

function validateSecret(name: SecretName, value: string): string | null {
  if (value.length < 8 || value.length > 16_384) return "Secret must be between 8 and 16,384 characters";

  if (name === "media.password" && !restreamBackend.passwordOk(value)) return restreamBackend.passwordRule;

  if (name === "alerts.telegram_token" && !/^\d{1,20}:[A-Za-z0-9_-]{20,128}$/.test(value))
    return "Must be a Telegram bot token from BotFather";

  if (name === "alerts.slack_webhook" && !/^https:\/\/hooks\.slack\.com\/services\/[\w-]+\/[\w-]+\/[\w-]+$/.test(value))
    return "Must be a Slack incoming webhook URL";

  if (name === "google.service_account") {
    try {
      const parsed = JSON.parse(value) as { client_email?: unknown; private_key?: unknown };
      if (typeof parsed.client_email === "string" && typeof parsed.private_key === "string") return null;
    } catch {
      /* reported below */
    }

    return "Must be the service account JSON key file (client_email and private_key)";
  }

  return null;
}

async function readSecretState(
  env: Bindings,
  name: SecretName,
): Promise<{ value: string | null; unreadable: boolean }> {
  const row = await env.DB.prepare("SELECT ciphertext, iv FROM secrets WHERE name = ?")
    .bind(name)
    .first<{ ciphertext: string; iv: string }>();

  if (!row) return { value: null, unreadable: false };

  try {
    return { value: await decryptSecret(row.ciphertext, row.iv, env.MASTER_KEY, name), unreadable: false };
  } catch {
    console.error(`Secret ${name} cannot be decrypted: check MASTER_KEY`);
    return { value: null, unreadable: true };
  }
}
