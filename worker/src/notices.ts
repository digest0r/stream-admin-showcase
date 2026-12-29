/** Notices at the Worker's edges: stored next to their English text, and as HTTP errors and failed results. */
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { type Notice, noticeText } from "../../shared/notices";

export { type Notice, type NoticeCode, notice, noticeText, type Param } from "../../shared/notices";

/** A notice as stored next to its English text; too long a one (a huge upstream detail) is not stored. */
export function storeNotice(item: Notice): string | null {
  const json = JSON.stringify(item);
  return json.length <= 4000 ? json : null;
}

export function readNotice(json: string | null): Notice | null {
  if (!json) return null;

  try {
    return JSON.parse(json) as Notice;
  } catch {
    return null;
  }
}

/** An HTTP error response: the English text plus the notice. */
export const reply = (context: { json: Context["json"] }, status: ContentfulStatusCode, item: Notice) =>
  context.json({ error: noticeText(item), notice: item }, status);

/** An expected failure as results carry it: the English text plus the notice. */
export const failure = <S extends number>(status: S, item: Notice) =>
  ({ ok: false, status, error: noticeText(item), notice: item }) as const;
