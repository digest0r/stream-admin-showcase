import type { KeyFields, Network } from "../api";
import { t } from "../i18n";

const K = t.keys;

export const NETWORKS: [Network, string][] = [
  ["alpha", "Alpha"],
  ["beta", "Beta"],
  ["custom", "Custom RTMP"],
];

export const networkLabel = (network: Network) => NETWORKS.find(([id]) => id === network)?.[1] ?? network;

/** Field and form error codes from the API, in the dashboard's language. */
export const describe = (code: string) => K.errors[code] ?? code;

export function eventLink(value: string) {
  const url = value.trim();
  return /^https?:\/\//i.test(url) && URL.canParse(url) ? url : null;
}

export const emptyForm = (date: string): KeyFields => ({
  date,
  network: "alpha",
  key: "",
  eventUrl: "",
  account: "",
});
