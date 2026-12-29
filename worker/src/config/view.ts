/** The settings view: what each integration shows and still needs, for `GET /api/settings`. */

import type { IntegrationId, SettingsView } from "../../../shared/settings-view";
import { DEFAULT_RUNDOWN, MIN_DECISION_LEAD_MIN, READY_BY_STEP, RUNDOWN_LIMIT_S, RUNDOWN_STEPS } from "../events/day";
import { isSecretName, readSecretMetadata } from "./secrets";
import { SETTING_KEYS, type SettingKey, settingScope } from "./setting-schema";
import { readValues } from "./settings";

export type Integration = IntegrationId;

const isEmpty = (value: unknown) => value === "" || (Array.isArray(value) && value.length === 0);

/** Everything the settings screen shows: values, secret hints, what applies and what is missing, the rundown rules. */
export async function readSettingsView(db: D1Database): Promise<Omit<SettingsView, "alerts">> {
  const [{ values, updatedAt }, secrets] = await Promise.all([readValues(db), readSecretMetadata(db)]);
  const setSecrets = new Set(secrets.map((secret) => secret.name));
  const rules = integrationRules(values);

  const integrations = Object.fromEntries(
    Object.entries(rules).map(([id, { secrets: secretNames, settings, needs }]) => {
      const missing = needs.filter((name) =>
        isSecretName(name) ? !setSecrets.has(name) : isEmpty(values[name as SettingKey]),
      );

      return [
        id,
        { configured: missing.length === 0, missing, optional: needs.length === 0, secrets: secretNames, settings },
      ];
    }),
  ) as SettingsView["integrations"];

  return {
    values,
    updatedAt,
    secrets,
    scopes: Object.fromEntries(SETTING_KEYS.map((key) => [key, settingScope(key)])),
    integrations,
    rundown: {
      steps: [...RUNDOWN_STEPS],
      defaults: DEFAULT_RUNDOWN,
      limitSeconds: RUNDOWN_LIMIT_S,
      readyBy: READY_BY_STEP,
      minLeadMinutes: MIN_DECISION_LEAD_MIN,
    },
  };
}

/**
 * Per integration: the secrets and settings it shows, in order, and the ones it needs before the automation can use
 * it (settings with a usable default are not needed).
 */
function integrationRules(
  values: Record<SettingKey, unknown>,
): Record<IntegrationId, { secrets: string[]; settings: string[]; needs: string[] }> {
  return {
    schedule: {
      secrets: [],
      settings: ["stream.playlist_source", "stream.decision_time", "stream.start_time", "stream.timezone"],
      needs: [],
    },
    hetzner: {
      secrets: ["hetzner.api_token"],
      settings: ["hetzner.image", "hetzner.max_hours"],
      needs: ["hetzner.api_token", "hetzner.locations"],
    },
    cloudflare: {
      secrets: ["cloudflare.tunnel_token"],
      settings: ["media.url"],
      needs: ["cloudflare.tunnel_token"],
    },
    media: {
      secrets: ["media.password"],
      settings: ["media.image", "media.restream_key"],
      needs: ["media.password"],
    },
    google: {
      secrets: ["google.service_account"],
      settings: ["google.playlist_sheet_id", "google.playlist_sheet_name", "google.drive_logs_folder_id"],
      needs: googleNeeds(values["stream.playlist_source"] === "database", !!values["google.drive_logs_folder_id"]),
    },
  };
}

/** With the in-app schedule as the source, Google is needed only for archiving logs. */
function googleNeeds(databaseSource: boolean, archivesLogs: boolean): string[] {
  if (databaseSource) return archivesLogs ? ["google.service_account"] : [];

  return ["google.service_account", "google.playlist_sheet_id", "google.playlist_sheet_name"];
}
