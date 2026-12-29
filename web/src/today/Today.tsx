import { useCallback, useEffect, useRef, useState } from "react";
import { api, type RunEvent, type Run as RunInfo, type StreamKey, type StreamStatus, type TodayView } from "../api";
import { speak, t } from "../i18n";
import { RunLog, useAction, useNow, usePoll, useToast } from "../ui";
import { Destinations } from "./Destinations";
import { destinations } from "./key-sync";
import { ServerPanel } from "./ServerPanel";
import { Slate } from "./Slate";
import { Timeline } from "./Timeline";
import { dayRows, FAST_POLL_MS, headline, pollEvery, videoProgress } from "./view";

const T = t.today;

/** The restream status (several calls to the server) and the day's keys are fetched at most this often. */
const STREAM_EVERY_MS = 30_000;

export function Today({ onLive }: { onLive: (live: boolean) => void }) {
  const [data, setData] = useState<TodayView | null>(null);
  const [active, setActive] = useState<RunInfo | null>(null);
  const [lastRun, setLastRun] = useState<RunInfo | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [stream, setStream] = useState<StreamStatus | null>(null);
  const [keys, setKeys] = useState<StreamKey[]>([]);
  const [checking, setChecking] = useState(false);
  const flash = useToast();
  const showPlaylistToast = useToast();
  const now = useNow();

  const shownEvents = useRef<{ runId: string; lastId: number } | null>(null);
  const streamAt = useRef(0);
  const keysAt = useRef(0);

  const load = useCallback(async () => {
    const seen = shownEvents.current;
    const wantStream = Date.now() - streamAt.current >= STREAM_EVERY_MS;
    const view = await api.today({ run: seen?.runId, after: seen?.lastId, stream: wantStream });
    setData(view);
    setActive(view.active);
    setLastRun(view.lastRun);
    const appended = view.eventsMode === "after";
    setEvents((previous) => (appended ? [...previous, ...view.events].slice(-200) : view.events));
    const lastId = view.events.at(-1)?.id ?? (appended ? seen?.lastId : undefined);
    shownEvents.current = view.lastRun && lastId ? { runId: view.lastRun.id, lastId } : null;

    if (view.active?.state !== "READY") setStream(null);
    else if (wantStream) {
      setStream(view.stream);
      streamAt.current = Date.now();
    }

    onLive(view.phase === "live");

    if (Date.now() - keysAt.current >= STREAM_EVERY_MS) {
      const list = await api.listKeys(view.today.date);
      setKeys(list.keys);

      keysAt.current = Date.now();
    }
  }, [onLive]);

  const reload = usePoll(
    () => load().catch((reason: Error) => flash(reason.message, "error")),
    data ? pollEvery(data, active, now) : FAST_POLL_MS,
  );

  /** After an action, the next load also fetches the restream and the keys. */
  const refresh = useCallback(() => {
    streamAt.current = 0;
    keysAt.current = 0;

    return reload();
  }, [reload]);

  const actions = useAction(refresh);
  const { busy, run } = actions;

  async function checkPlaylist() {
    setChecking(true);
    showPlaylistToast(T.checkingPlaylist, "busy");

    try {
      const result = await api.checkToday();

      if (result.status === "NO_STREAM") {
        showPlaylistToast(`${T.noStream}. ${speak(result.reason) ?? ""}`.trim());
      } else {
        const found = T.checkFound(result.startTime);
        const video = result.videoName || undefined;

        if (result.status === "PLANNED") showPlaylistToast(found, "ok", video);
        else {
          const reason = result.reason.code === "day.late_decision" ? T.checkPastStart : speak(result.reason);
          showPlaylistToast(reason ? `${found} ${reason}` : found, "error", video);
        }
      }
    } catch (reason) {
      showPlaylistToast((reason as Error).message, "error");
    } finally {
      setChecking(false);
    }
  }

  // Poll the moment the decision time comes: that poll makes the decision, so the server shows up within seconds.
  const pendingDecision = !!data?.autoMode && data.phase === "undecided";

  const decisionAt = data ? Date.parse(data.today.decisionAt) : 0;

  useEffect(() => {
    if (!pendingDecision) return;

    const wait = decisionAt - Date.now();
    if (wait < 0 || wait > 24 * 3600_000) return;

    const timer = setTimeout(() => void reload(), wait + 1_000);
    return () => clearTimeout(timer);
  }, [pendingDecision, decisionAt, reload]);

  if (!data) return <p className="loading">{T.loading}</p>;

  const plan = data.today;
  const head = headline(data, data.event ?? undefined, now);

  const todayKeys = keys.filter((key) => key.date === plan.date);
  const view = destinations(todayKeys, stream);
  const ready = active?.state === "READY" ? active : null;
  const progress = videoProgress(data, stream, now);

  return (
    <div className="today">
      <Slate
        data={data}
        head={head}
        progress={progress}
        now={now}
        busy={busy}
        run={run}
        checking={checking}
        onCheckPlaylist={() => void checkPlaylist()}
      />
      <Timeline rows={dayRows(data)} stopped={data.phase === "stopped"} autoMode={data.autoMode} now={now} />

      <div className="today-main">
        <Destinations
          date={plan.date}
          timeZone={plan.timeZone}
          view={view}
          upcoming={keys.filter((key) => key.date > plan.date && key.status !== "purged")}
          runId={ready?.id ?? null}
          restream={!!stream?.restream}
          actions={actions}
        />
      </div>

      <div className="desk">
        <ServerPanel
          active={active}
          last={lastRun}
          restream={!!stream?.restream}
          date={plan.date}
          timeZone={plan.timeZone}
          busy={busy}
          run={run}
        />
        <RunLog events={events} date={lastRun?.date} empty={T.logEmpty} timeZone={plan.timeZone} />
      </div>
    </div>
  );
}
