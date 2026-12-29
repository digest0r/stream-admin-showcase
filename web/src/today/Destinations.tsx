/** Today's keys and the restream's outputs side by side: what is stored, what is on the server, what is live. */
import { Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { api, type StreamKey } from "../api";
import { t } from "../i18n";
import { KeyDialog } from "../keys/KeyDialog";
import { useReceivedAt } from "../keys/received-at";
import { type Actions, shortDate } from "../ui";
import { KeyDestination, StrayDestination } from "./DestinationRows";
import type { Destinations as DestinationsView } from "./key-sync";

type DestinationsProps = {
  /** Today's stream date: where a new key goes unless its date is changed. */
  date: string;
  timeZone: string;
  view: DestinationsView;
  upcoming: StreamKey[];
  runId: string | null;
  restream: boolean;
  actions: Actions;
};

const D = t.today.destinations;

export function Destinations(props: DestinationsProps) {
  const { date, view, upcoming, runId, restream, actions, timeZone } = props;
  const { busy, run } = actions;
  const stray = view.stray.length;
  const [adding, setAdding] = useState(false);

  const receivedAt = useReceivedAt(timeZone);

  return (
    <section className="panel destinations" aria-labelledby="destinations-title">
      <div className="panel-head">
        <h2 className="label" id="destinations-title">
          {D.title}
        </h2>
        <KeyCounts view={view} restream={restream} />
        <div className="destination-actions">
          <button
            type="button"
            className="icon-action icon-button"
            title={D.addKey}
            aria-label={D.addKey}
            aria-haspopup="dialog"
            onClick={() => setAdding(true)}
          >
            <Plus size={18} aria-hidden="true" />
          </button>
          {runId && (
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void run(() => api.setupStream(runId, {}), t.restream.synced)}
            >
              <RefreshCw size={15} aria-hidden="true" />
              {D.sync}
            </button>
          )}
        </div>
      </div>
      <DriftLine view={view} restream={restream} stray={stray} />
      {view.rows.length + stray === 0 ? (
        <p className="quiet-text">{D.empty}</p>
      ) : (
        <div className="table-scroll">
          <table className="destinations-table">
            <thead>
              <tr>
                <th>{D.columns.network}</th>
                <th>{D.columns.key}</th>
                <th>{t.keys.columns.receivedAt}</th>
                <th>{D.columns.server}</th>
                <th>{D.columns.output}</th>
                <th>
                  <span className="visually-hidden">{D.columns.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((row) => (
                <KeyDestination
                  key={row.key.id}
                  row={row}
                  actions={actions}
                  receivedAt={receivedAt(row.key.createdAt)}
                />
              ))}
              {view.stray.map((output) => (
                <StrayDestination key={output.id} output={output} runId={runId} busy={busy} run={run} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="quiet-text">
        {upcoming.length ? D.upcoming(byDay(upcoming)) : D.noUpcoming} · <a href="#history">{D.allKeys}</a>
      </p>
      {adding && <KeyDialog date={date} onClose={() => setAdding(false)} onSaved={() => actions.saved(t.keys.added)} />}
    </section>
  );
}

/** Count all stored keys, but compare live keys only with those expected to stream; after the stream, the purged. */
function KeyCounts({ view, restream }: { view: DestinationsView; restream: boolean }) {
  const tone = liveTone(restream, view.live, view.expected);

  return (
    <dl className="counts">
      <div>
        <dt>{D.keysCount}</dt>
        <dd>{view.rows.length}</dd>
      </div>
      {!restream && view.purged > 0 ? (
        <div className="is-quiet">
          <dt>{D.purgedCount}</dt>
          <dd>{view.purged}</dd>
        </div>
      ) : (
        <div className={`is-${tone}`}>
          <dt>{D.liveCount}</dt>
          <dd>{restream ? `${view.live} / ${view.expected}` : "—"}</dd>
        </div>
      )}
    </dl>
  );
}

function liveTone(restream: boolean, live: number, total: number) {
  if (!restream || !total) return "quiet";

  return live === total ? "ok" : "warn";
}

function DriftLine({ view, restream, stray }: { view: DestinationsView; restream: boolean; stray: number }) {
  if (!restream) {
    if (view.purged > 0 && view.expected === 0) return <p className="drift">{D.purgedAfter(view.purged)}</p>;

    return null;
  }

  if (view.missing + stray === 0) return null;

  return <p className="drift is-off">{D.drift(view.missing, stray)}</p>;
}

/** Upcoming keys counted per day, in date order. */
function byDay(keys: StreamKey[]) {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key.date, (counts.get(key.date) ?? 0) + 1);

  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ label: shortDate(date), count }));
}
