import { t } from "../i18n";
import { calendarDate } from "../ui";

export const searchName = (name: string) =>
  name
    .trim()
    .toLocaleLowerCase(t.locale)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

export function adjacentMonth(month: string, offset: number) {
  const date = calendarDate(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
