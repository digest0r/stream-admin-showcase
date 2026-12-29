import { useState } from "react";
import type { Integration, IntegrationView } from "../api";
import { RundownEditor } from "./RundownEditor";
import { SecretField } from "./SecretField";
import { ServerChoice } from "./ServerChoice";
import { SettingField } from "./SettingField";
import { fieldDef, RARE, type SectionProps, secretDef, T, words } from "./words";

/** One integration's section: what it is for, its state, and the fields the Worker says apply. */
export function SetupSection({ id, data, reload, save }: SectionProps) {
  const status = data.integrations[id];
  const { title, purpose } = T.sections[id];
  const fields = status.settings.filter((key) => !RARE.has(key)).map(fieldDef);
  const rare = status.settings.filter((key) => RARE.has(key)).map(fieldDef);
  const [more, setMore] = useState(false);

  return (
    <section
      id={`setup-${id}`}
      className={`integration${status.configured ? "" : " pending"}`}
      aria-labelledby={`setup-${id}-title`}
    >
      <header className="integration-head">
        <h2 className="integration-title" id={`setup-${id}-title`}>
          {title}
        </h2>
        <span className="integration-state">{integrationState(id, status)}</span>
        <p className="integration-purpose">{purpose}</p>
      </header>
      <div className="integration-body">
        {id === "hetzner" && <ServerChoice data={data} save={save} />}
        {fields.length > 0 && (
          <div className="fields">
            {fields.map((field) => (
              <SettingField key={field.key} def={field} value={data.values[field.key]} save={save} />
            ))}
          </div>
        )}
        {status.secrets.map((name) => (
          <SecretField key={name} def={secretDef(name)} data={data} reload={reload} />
        ))}
        {id === "schedule" && <RundownEditor data={data} save={save} />}
        {rare.length > 0 && (
          <>
            <button type="button" className="link" aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? T.fewer : T.more}
            </button>
            {more && (
              <div className="fields">
                {rare.map((field) => (
                  <SettingField key={field.key} def={field} value={data.values[field.key]} save={save} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** The section's state line: what is missing, or how it is set up. */
function integrationState(id: Integration, status: IntegrationView) {
  if (!status.configured) return T.needs(status.missing.map((name) => words(name).label).join(", "));

  if (id === "schedule") return T.set;

  return status.optional ? T.optional : T.connected;
}
