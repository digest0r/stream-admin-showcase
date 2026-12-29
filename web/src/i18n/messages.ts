import type { NoticeCode } from "../../../shared/notices";
import type { en } from "./en";

/** What the Worker reports: a code with params, where a param may be a nested notice. */
export type Notice = { code: string; params?: Record<string, string | number | Notice> };

/** Params of a Worker notice, already rendered to text (nested notices included). */
export type NoticeParams = Record<string, string>;

/** Notice texts by code; a code left out shows the shared English text. */
export type NoticeTexts = Partial<Record<NoticeCode, (params: NoticeParams) => string>>;

/** Every text the dashboard shows. English sets the shape; another language that misses one does not compile. */
export type Messages = typeof en;
