/** The Setup screen: one section per integration as the Worker describes it, alert channels and users. */
import { useState } from "react";
import { api, type Integration, type SettingsResponse } from "../api";
import { t } from "../i18n";
import { usePoll, useToast } from "../ui";
import { AlertDestination } from "./AlertDestination";
import { SetupSection } from "./SetupSection";
import { T } from "./words";

/** Section order on the screen. What each section holds, and whether it is complete, comes from the Worker. */
const SECTION_ORDER: Integration[] = ["schedule", "hetzner", "cloudflare", "media", "google"];

export function Setup() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const flash = useToast();

  const reload = usePoll(
    () =>
      api
        .settings()
        .then(setData)
        .catch((reason: Error) => flash(reason.message, "error")),
    5 * 60_000,
  );

  async function save(key: string, value: unknown) {
    await api.saveSetting(key, value);
    await reload();
  }

  if (!data) return <p className="loading">{T.loading}</p>;

  const pending = SECTION_ORDER.filter((id) => !data.integrations[id].configured).length;

  return (
    <section className="page">
      <h1 className="page-title">{T.title}</h1>
      <p className="page-lead">
        {pending === 0 ? T.allSet : T.pending(pending, SECTION_ORDER.length)} {T.secretsNote}
      </p>
      <nav className="setup-index" aria-label={T.title}>
        {SECTION_ORDER.map((id) => {
          const ready = data.integrations[id].configured;

          return (
            <button
              key={id}
              type="button"
              className={ready ? "ready" : "pending"}
              onClick={() => document.getElementById(`setup-${id}`)?.scrollIntoView({ behavior: "smooth" })}
            >
              <span className="dot" aria-hidden="true" />
              {T.sections[id].title}
            </button>
          );
        })}
        <button
          type="button"
          className="ready"
          onClick={() => document.getElementById("setup-alerts")?.scrollIntoView({ behavior: "smooth" })}
        >
          <span className="dot" aria-hidden="true" />
          {T.alerts.title}
        </button>
        <button
          type="button"
          className="ready"
          onClick={() => document.getElementById("setup-users")?.scrollIntoView({ behavior: "smooth" })}
        >
          <span className="dot" aria-hidden="true" />
          {t.users.title}
        </button>
      </nav>
      {SECTION_ORDER.map((id) => (
        <SetupSection key={id} id={id} data={data} reload={reload} save={save} />
      ))}
      <section id="setup-alerts" className="integration" aria-labelledby="setup-alerts-title">
        <header className="integration-head">
          <h2 className="integration-title" id="setup-alerts-title">
            {T.alerts.title}
          </h2>
          <span className="integration-state">{T.optional}</span>
          <p className="integration-purpose">{T.alerts.purpose}</p>
        </header>
        <div className="integration-body">
          {data.alerts.map((destination) => (
            <AlertDestination
              key={destination.provider}
              destination={destination}
              data={data}
              reload={reload}
              save={save}
            />
          ))}
        </div>
      </section>
    </section>
  );
}
