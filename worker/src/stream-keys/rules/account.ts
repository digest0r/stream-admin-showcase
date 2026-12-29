/** The account field: who owns the destination, never a link. */
import { LIMITS } from "./";

export type AccountErrorCode = "account_required" | "account_too_long" | "account_is_link";

export type AccountResult = { ok: true; value: string } | { ok: false; error: AccountErrorCode };

export const LINK_LIKE = /(https?:|www\.|\/\/|\.(com|sk|cz|net|org|me|ws|in)(\/|$))/i;

export function normalizeAccount(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function validateAccount(raw: string): AccountResult {
  const value = normalizeAccount(raw);
  if (!value) return { ok: false, error: "account_required" };

  if (value.length > LIMITS.account) return { ok: false, error: "account_too_long" };

  if (LINK_LIKE.test(value)) return { ok: false, error: "account_is_link" };

  return { ok: true, value };
}
