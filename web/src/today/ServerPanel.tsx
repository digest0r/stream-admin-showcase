import { useState } from "react";
import { api, type Run as RunInfo, say } from "../api";
import { t } from "../i18n";
import { clock, duration, euros, runCost, useNow } from "../ui";
import { Playback } from "./Playback";
import type { Run } from "./view";

const S = t.server;
const STATE_WORDS: Record<RunInfo["state"], string> = S.states;

export function ServerPanel(props: {
  active: RunInfo | null;
  last: RunInfo | null;
  restream: boolean;
  date: string;
  timeZone: string;
  busy: boolean;
  run: Run;
}) {
  const { active, last, date, timeZone, busy, run } = props;
  const [starting, setStarting] = useState(false);
  const now = useNow(60_000);
  const [form, setForm] = useState({ date, serverType: "", location: "" });

  if (!active)
    return (
      <section className="panel">
        <h2 className="label">{S.title}</h2>
        <Stats state={S.notRunning} cost={last ? runCost(last) : null} idle />
        {last && (
          <p className="quiet-text">
            {S.last} {STATE_WORDS[last.state].toLowerCase()}
            {last.outcome ? `, ${say(last.outcome, last.outcomeNotice)}` : ""}
            {runCost(last) !== null ? ` · ${euros(runCost(last)!)}` : ""}
          </p>
        )}
        {!starting ? (
          <button type="button" className="ghost" onClick={() => setStarting(true)}>
            {S.startByHand}
          </button>
        ) : (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();

              void run(
                () =>
                  api.createRun({
                    date: form.date,
                    serverType: form.serverType || undefined,
                    location: form.location || undefined,
                  }),
                S.requested,
              ).then(() => setStarting(false));
            }}
          >
            <label>
              {S.day} <small>{S.dayHelp}</small>
              <input
                type="date"
                required
                value={form.date}
                onChange={(event) => setForm({ ...form, date: event.target.value })}
              />
            </label>
            <div className="row">
              <label>
                {S.type}
                <input
                  value={form.serverType}
                  placeholder={S.asSetUp}
                  onChange={(event) => setForm({ ...form, serverType: event.target.value.trim() })}
                />
              </label>
              <label>
                {S.location}
                <input
                  value={form.location}
                  placeholder={S.asSetUp}
                  onChange={(event) => setForm({ ...form, location: event.target.value.trim() })}
                />
              </label>
            </div>
            <p className="quiet-text">{S.billing}</p>
            <div className="row">
              <button type="submit" className="primary" disabled={busy}>
                {S.start}
              </button>
              <button type="button" className="ghost" onClick={() => setStarting(false)}>
                {t.common.cancel}
              </button>
            </div>
          </form>
        )}
      </section>
    );

  const cost = runCost(active, now);

  return (
    <section className="panel">
      <h2 className="label">{S.title}</h2>
      <Stats
        state={STATE_WORDS[active.state]}
        dot={active.state.toLowerCase()}
        note={active.state === "PROVISIONING" ? S.usually : undefined}
        cost={cost}
      />
      <dl className="facts">
        <dt>{S.machine}</dt>
        <dd>
          {active.serverType ?? "—"} · {active.location ?? "—"}
        </dd>
        {active.serverIp && (
          <>
            <dt>{S.address}</dt>
            <dd className="mono">{active.serverIp}</dd>
          </>
        )}
        <dt>{S.runningSince}</dt>
        <dd className="mono">
          {clock(active.createdAt, timeZone)} · {duration(now - Date.parse(active.createdAt)).slice(0, 5)}
        </dd>
        {active.expiresAt && (
          <>
            <dt>{S.deleteBy}</dt>
            <dd className="mono">{clock(active.expiresAt, timeZone)}</dd>
          </>
        )}
      </dl>
      <button
        type="button"
        className="danger"
        disabled={busy}
        onClick={() => {
          if (confirm(S.confirmDelete)) void run(() => api.teardown(active.id), S.deleted);
        }}
      >
        {S.delete}
      </button>
      {active.state === "READY" && (
        <Playback key={active.id} runId={active.id} ready={props.restream} busy={busy} run={run} />
      )}
    </section>
  );
}

/** The server's state and what it cost today, as big as the key counts next to the keys. */
function Stats(props: { state: string; dot?: string; note?: string; cost: number | null; idle?: boolean }) {
  return (
    <dl className="counts counts-server">
      <div className={props.idle ? "is-quiet" : undefined}>
        <dt>{S.stateLabel}</dt>
        <dd>
          {props.dot && <span className={`dot dot-${props.dot}`} aria-hidden="true" />}
          {props.state}
        </dd>
        {props.note && <dd className="counts-note">{props.note}</dd>}
      </div>
      <div>
        <dt>{t.today.costToday}</dt>
        <dd>{props.cost === null ? "—" : euros(props.cost)}</dd>
      </div>
    </dl>
  );
}
