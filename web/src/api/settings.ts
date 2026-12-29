/** Settings and secrets: what the Worker says applies, and saving one value. */
import type { IntegrationId, IntegrationView, SettingsView } from "../../../shared/settings-view";
import { at, getJson, send } from "./client";

export type SettingsResponse = SettingsView;
export type Integration = IntegrationId;

export type { IntegrationView };

export const settingsApi = {
  settings: () => getJson<SettingsResponse>("/api/settings"),
  saveSetting: (key: string, value: unknown) => send(at("/api/settings", key), "PUT", { value }),
  testAlert: (provider: string) => send(`${at("/api/settings/alerts", provider)}/test`, "POST"),
  saveSecret: (name: string, value: string) => send(at("/api/secrets", name), "PUT", { value }),
  clearSecret: (name: string) => send(at("/api/secrets", name), "DELETE"),
};
