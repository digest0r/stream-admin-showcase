import { env } from "cloudflare:test";
import { writeSetting } from "../src/config";
import { encryptSecret } from "../src/crypto";

/** Tables every settings-dependent test clears. */
export const SETTINGS_TABLES = ["settings", "profile_settings"];

/** Stores a setting the way the dashboard does, in its instance or profile table. */
export async function setSetting(key: string, value: unknown) {
  const problem = await writeSetting(env.DB, key, value);
  if (problem) throw new Error(`setSetting(${key}): ${problem.code}`);
}

/** Stores an encrypted secret directly, as the dashboard would after validating it. */
export async function setSecret(name: string, value: string) {
  const encrypted = await encryptSecret(value, env.MASTER_KEY, name);

  await env.DB.prepare(
    "INSERT OR REPLACE INTO secrets (name, ciphertext, iv, last4, updated_by) VALUES (?, ?, ?, '', 'test')",
  )
    .bind(name, encrypted.ciphertext, encrypted.iv)
    .run();
}
