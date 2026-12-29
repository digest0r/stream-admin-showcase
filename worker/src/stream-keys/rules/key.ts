/** The stream key field: cleaning pasted input and checking it fits the network. */
import { LIMITS } from "./";
import type { Network } from "./networks";

export type KeyErrorCode =
  | "key_required"
  | "key_too_long"
  | "key_alpha_format"
  | "key_beta_format"
  | "key_custom_format"
  | "key_looks_like_alpha"
  | "key_looks_like_beta";

export type KeyResult = { ok: true; value: string } | { ok: false; error: KeyErrorCode };

/** Networks whose keys have a recognisable shape. */
type KeyedNetwork = Exclude<Network, "custom">;

const KEY_PATTERNS: Record<KeyedNetwork, RegExp> = {
  alpha: /^AL-[A-Za-z0-9_-]{10,250}$/,
  beta: /^[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}$/,
};

const FORMAT_ERROR = {
  alpha: "key_alpha_format",
  beta: "key_beta_format",
  custom: "key_custom_format",
} as const satisfies Record<Network, KeyErrorCode>;

const LOOKS_LIKE = {
  alpha: "key_looks_like_alpha",
  beta: "key_looks_like_beta",
} as const satisfies Record<KeyedNetwork, KeyErrorCode>;

const FULL_URL = /^rtmps?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*(:\d{1,5})?(\/[\w.~-]+){2,}$/i;

// Spaces, tabs, newlines and invisible characters that sneak in when copying.
const INVISIBLE = /[\s\u200B-\u200D\u2060\uFEFF]/g;

/** A full RTMP URL (server + key), stored and used as the output URL as it is. */
export const isFullRtmpUrl = (value: string) => FULL_URL.test(value);

export function validateKey(network: Network, raw: string): KeyResult {
  const cleaned = raw.replace(INVISIBLE, "");
  if (!cleaned) return { ok: false, error: "key_required" };

  if (cleaned.length > LIMITS.key) return { ok: false, error: "key_too_long" };

  const key = network === "custom" ? cleaned : stripRtmpServer(cleaned);
  const fits = network === "custom" ? isFullRtmpUrl(key) : KEY_PATTERNS[network].test(key);
  if (fits) return { ok: true, value: key };

  // The most common mistake is a right key under the wrong network: say so instead of "bad format".
  const guessed = guessNetwork(key);

  return { ok: false, error: guessed && guessed !== network ? LOOKS_LIKE[guessed] : FORMAT_ERROR[network] };
}

/** If someone pasted the whole RTMP URL, keep only the last path segment. */
function stripRtmpServer(value: string): string {
  if (!/^rtmps?:\/\//i.test(value)) return value;

  return value.split("/").filter(Boolean).pop() ?? value;
}

function guessNetwork(value: string): KeyedNetwork | null {
  if (KEY_PATTERNS.alpha.test(value)) return "alpha";

  return KEY_PATTERNS.beta.test(value) ? "beta" : null;
}
