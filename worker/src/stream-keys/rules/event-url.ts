/** The optional event link: https only. */
import { LIMITS } from "./";

export type UrlErrorCode = "url_not_https" | "url_invalid" | "url_too_long";

export type UrlResult = { ok: true; value: string } | { ok: false; error: UrlErrorCode };

/** Optional field: empty input is valid and yields "". */
export function validateEventUrl(raw: string): UrlResult {
  const value = raw.trim();
  if (!value) return { ok: true, value: "" };

  if (value.length > LIMITS.eventUrl) return { ok: false, error: "url_too_long" };

  if (!/^https:\/\//i.test(value)) return { ok: false, error: "url_not_https" };

  try {
    const url = new URL(value);

    if (url.protocol !== "https:" || !url.hostname.includes(".") || /\s/.test(value)) {
      return { ok: false, error: "url_invalid" };
    }

    return { ok: true, value: url.toString() };
  } catch {
    return { ok: false, error: "url_invalid" };
  }
}
