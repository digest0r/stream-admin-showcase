/**
 * The dashboard's language: the one chosen here, else the first of the browser's languages that has a catalogue, else
 * English. To add a language, export a `Messages` object from a new file and list it in `CATALOGS` and `LANGUAGES`.
 */
import { isNoticeCode, noticeText } from "../../../shared/notices";
import { en } from "./en";
import type { Messages, Notice } from "./messages";
import { sk } from "./sk";

export type { Messages, Notice } from "./messages";

type Language = keyof typeof CATALOGS;

const CATALOGS = { en, sk };

export const LANGUAGES: Record<Language, string> = { en: "English", sk: "Slovenčina" };

const STORAGE_KEY = "language";

/** Read once per page load, so every module can take its texts as constants; changing the language reloads. */
export const lang = pick();

export const t: Messages = CATALOGS[lang];

/** Remembers the language and reloads the page in it. */
export function chooseLanguage(language: string) {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Without storage the choice cannot survive the reload, and the browser's language stays.
  }

  location.reload();
}

/** A Worker notice in `messages`; null for a code this build does not know (show the Worker's English text). */
export function speak(notice: Notice | null | undefined, messages: Messages = t): string | null {
  if (!notice || !isNoticeCode(notice.code)) return null;

  const params: Record<string, string> = {};

  for (const [key, value] of Object.entries(notice.params ?? {})) {
    const text = typeof value === "object" ? speak(value, messages) : String(value);
    if (text === null) return null;

    params[key] = text;
  }

  return messages.notices[notice.code]?.(params) ?? noticeText({ code: notice.code, params });
}

function pick(): Language {
  const preferred = [stored(), ...(navigator.languages ?? [navigator.language])];

  for (const tag of preferred) {
    const base = tag?.slice(0, 2).toLowerCase();
    if (base && Object.hasOwn(CATALOGS, base)) return base as Language;
  }

  return "en";
}

function stored() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}
