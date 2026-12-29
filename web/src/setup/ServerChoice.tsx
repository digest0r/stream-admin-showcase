/** The Hetzner server type, fallbacks and locations, from the live catalog. */
import { useEffect, useState } from "react";
import { api, type Catalog, type SettingsResponse } from "../api";
import { t } from "../i18n";
import { useToast, useToastMessage } from "../ui";
import { list, problem, str, T } from "./words";

/**
 * Hetzner names carry the size as the first digit of their number (cpx22, ccx33, cx43). A stream never needs more than
 * size 3, so bigger types stay hidden until asked for; a chosen type is always shown.
 */
const MAX_SIZE = 3;

/** Server type, fallbacks and locations from the live Hetzner catalogue, fetched once the API token is saved. */
export function ServerChoice({
  data,
  save,
}: {
  data: SettingsResponse;
  save: (key: string, value: unknown) => Promise<void>;
}) {
  const flash = useToast();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allTypes, setAllTypes] = useState(false);
  const token = data.secrets.find((secret) => secret.name === "hetzner.api_token")?.updatedAt;

  useEffect(() => {
    if (!token) return;

    setError(null);

    api
      .catalog()
      .then(setCatalog)
      .catch((reason: Error) => setError(reason.message));
  }, [token]);

  useToastMessage(error && T.catalogFailed(error));
  if (!token) return <p className="quiet-text">{T.hetznerNoToken}</p>;

  if (error) return null;

  if (!catalog) return <p className="quiet-text">{T.catalogLoading}</p>;

  const type = str(data.values["hetzner.server_type"]);
  const fallbacks = list(data.values["hetzner.server_type_fallbacks"]);
  const locations = list(data.values["hetzner.locations"]);

  const update = (key: string, value: unknown) =>
    save(key, value)
      .then(() => flash(t.common.saved))
      .catch((reason) => flash(problem(key, reason), "error"));

  const toggle = (values: string[], name: string) =>
    values.includes(name) ? values.filter((entry) => entry !== name) : [...values, name];

  const price = (name: string) => {
    const entry = catalog.serverTypes.find((candidate) => candidate.name === name);
    const here = entry?.locations.filter((location) => !locations.length || locations.includes(location.name));
    return here?.length ? Math.min(...here.map((location) => location.hourly)) : null;
  };

  const chosen = (name: string) => name === type || fallbacks.includes(name);
  const shownTypes = catalog.serverTypes.filter((entry) => allTypes || chosen(entry.name) || isSmallType(entry.name));
  const hidden = catalog.serverTypes.length - shownTypes.length;

  return (
    <div className="server-choice">
      <fieldset>
        <legend className="field-label">{T.locations}</legend>
        <div className="chips">
          {catalog.locations.map((location) => {
            const position = locations.indexOf(location.name);

            return (
              <button
                key={location.name}
                type="button"
                className={`chip${position >= 0 ? " on" : ""}`}
                aria-pressed={position >= 0}
                onClick={() => void update("hetzner.locations", toggle(locations, location.name))}
              >
                {position >= 0 && <span className="chip-order">{position + 1}</span>}
                {location.name}
                <small>{location.city}</small>
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="field-label">{T.serverTypes}</legend>
        <div className="table-scroll">
          <table className="data-table types">
            <thead>
              <tr>
                <th>{T.columns.type}</th>
                <th>{T.columns.cpu}</th>
                <th>{T.columns.ram}</th>
                <th>{T.columns.price}</th>
                <th>{T.columns.use}</th>
              </tr>
            </thead>
            <tbody>
              {shownTypes.map((entry) => {
                const hourly = price(entry.name);
                const role = serverRole(entry.name, type, fallbacks);
                const unavailable = hourly === null ? "unavailable" : undefined;

                return (
                  <tr key={entry.name} className={role ? `is-${role}` : unavailable}>
                    <td className="mono">{entry.name}</td>
                    <td>{entry.cores}</td>
                    <td>{entry.memory} GB</td>
                    <td className="mono">
                      {hourly === null ? "—" : hourly.toLocaleString(t.locale, { minimumFractionDigits: 4 })}
                    </td>
                    <td>
                      {role === "main" ? (
                        <strong>{T.firstChoice}</strong>
                      ) : (
                        <span className="row">
                          <button
                            type="button"
                            className="link"
                            onClick={() => void update("hetzner.server_type", entry.name)}
                          >
                            {T.makeFirst}
                          </button>
                          <button
                            type="button"
                            className="link"
                            onClick={() => void update("hetzner.server_type_fallbacks", toggle(fallbacks, entry.name))}
                          >
                            {role === "fallback" ? T.fallbackN(fallbacks.indexOf(entry.name) + 1) : T.fallback}
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {(hidden > 0 || allTypes) && (
          <button type="button" className="link" aria-expanded={allTypes} onClick={() => setAllTypes(!allTypes)}>
            {allTypes ? T.fewerTypes : T.allTypes(hidden)}
          </button>
        )}
        {price(type) === null && <p className="field-error">{T.notOffered(type)}</p>}
      </fieldset>
    </div>
  );
}

const isSmallType = (name: string) => {
  const digit = name.match(/\d/)?.[0];
  return digit === undefined || Number(digit) <= MAX_SIZE;
};

/** Whether a server type is the main choice, a fallback, or not chosen (""). */
function serverRole(name: string, main: string, fallbacks: string[]) {
  if (name === main) return "main";

  return fallbacks.includes(name) ? "fallback" : "";
}
