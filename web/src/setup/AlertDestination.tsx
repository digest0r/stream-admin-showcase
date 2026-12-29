import { api } from "../api";
import { t } from "../i18n";
import { useAction } from "../ui";
import { SecretField } from "./SecretField";
import { SettingField } from "./SettingField";
import { type AlertChannel, type SectionProps, secretDef, T } from "./words";

export function AlertDestination({
  destination,
  data,
  reload,
  save,
}: Omit<SectionProps, "id"> & { destination: AlertChannel }) {
  const { provider, secret, setting: field } = destination;
  const value = field ? data.values[field] : undefined;
  const ready = data.secrets.some((entry) => entry.name === secret) && (!field || !!value);
  const { busy, run } = useAction();

  return (
    <div>
      <h3 className="field-label">{T.alerts.providers[provider as keyof typeof T.alerts.providers] ?? provider}</h3>
      {field && <SettingField def={{ key: field }} value={value} save={save} />}
      <SecretField def={secretDef(secret)} data={data} reload={reload} />
      <div className="row wrap">
        <button
          type="button"
          className="ghost"
          disabled={!ready || busy}
          onClick={() => void run(() => api.testAlert(provider), T.alerts.sent)}
        >
          {busy ? t.common.working : T.alerts.test}
        </button>
      </div>
    </div>
  );
}
