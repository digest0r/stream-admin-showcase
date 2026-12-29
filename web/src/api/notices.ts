import { type Notice, speak } from "../i18n";

/** The worker's text for a day reason, a run outcome or a log line, in the dashboard's language when it has one. */
export const say = (text: string | null, notice: Notice | null | undefined) => speak(notice) ?? text;
