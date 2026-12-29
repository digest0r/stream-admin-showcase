/** One server run of the day: its facts in the header, its log loaded when opened. */
import { api, type Run, say } from "../api";
import { t } from "../i18n";
import { clock, euros, RunLog, runCost, useLoaded, useToastMessage } from "../ui";
import { Fold } from "./Fold";

const H = t.history;

export function RunFold({ run, timeZone, asOf }: { run: Run; timeZone: string; asOf: number }) {
  const cost = runCost(run, asOf);

  return (
    <Fold
      title={
        <>
          {H.serverTitle}{" "}
          <span className="fold-detail mono">
            {run.serverType ?? "—"} · {run.location ?? "—"}
          </span>
        </>
      }
      aside={
        <span className="quiet-text">
          {clock(run.createdAt, timeZone)}–{run.deletedAt ? clock(run.deletedAt, timeZone) : H.now} ·{" "}
          {cost === null ? H.noPrice : euros(cost)} ·{" "}
          {say(run.outcome, run.outcomeNotice) ?? t.server.states[run.state].toLowerCase()}
        </span>
      }
    >
      <ArchivedLog runId={run.id} timeZone={timeZone} />
    </Fold>
  );
}

function ArchivedLog({ runId, timeZone }: { runId: string; timeZone: string }) {
  const { value: events, error } = useLoaded(() => api.run(runId).then((data) => data.events), [runId]);
  useToastMessage(error);
  if (error) return null;

  if (!events) return <p className="loading">{H.loadingLog}</p>;

  return <RunLog events={events} timeZone={timeZone} empty={H.emptyLog} />;
}
