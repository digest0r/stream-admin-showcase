/**
 * Instance configuration: plain settings and encrypted secrets, grouped by integration.
 *
 * Callers read a typed `Config` (one query) and ask for the secrets they need. Raw `settings` / `secrets` rows and
 * their dotted keys stay inside this module; the dashboard writes them through `writeSetting` / `writeSecret`.
 */

export {
  clearSecret,
  getSecret,
  type RequiredSecrets,
  requireSecrets,
  type SecretName,
  writeSecret,
} from "./secrets";
export {
  DEFAULT_PROFILE,
  GOOGLE_ID,
  HETZNER_IDENTIFIER,
  SETTING_KEYS,
  type SettingKey,
  settingScope,
  validateSetting,
} from "./setting-schema";
export { type Config, type PlaylistSource, readConfig, writeSetting } from "./settings";
export { type Integration, readSettingsView } from "./view";
