/** The top of the Today screen: the day, what happens next with its countdown, and the day's controls. */
import { api, type TodayView } from "../api";
import { t } from "../i18n";
import { ActionMenu, duration, longDate, type MenuAction } from "../ui";
import type { Headline, Run, VideoProgress } from "./view";

type SlateProps = {
  data: TodayView;
  head: Headline;
  progress: VideoProgress | null;
  now: number;
  busy: boolean;
  run: Run;
  checking: boolean;
  onCheckPlaylist: () => void;
};

const T = t.today;

export function Slate({ data, head, progress, now, busy, run, checking, onCheckPlaylist }: SlateProps) {
  const plan = data.today;
  const actions = menuActions({ data, run, checking, onCheckPlaylist });

  return (
    <section className={`slate${head.live ? " is-live" : ""}`} aria-live="polite">
      <p className="slate-date">
        {longDate(plan.date)} <span>· {plan.timeZone}</span>
      </p>
      <h1 className="slate-title">{head.title}</h1>
      {head.note && <p className="slate-note">{head.note}</p>}
      {progress ? (
        <VideoClock progress={progress} />
      ) : (
        head.target && (
          <p className="timecode">
            <span className="timecode-sign">{head.live ? "+" : "−"}</span>
            {duration(Math.abs(head.target.at - now))}
            <span className="timecode-label">{head.target.label}</span>
          </p>
        )
      )}
      <div className="slate-controls">
        <label className="switch">
          <input
            type="checkbox"
            checked={data.autoMode}
            disabled={busy}
            onChange={(event) => {
              const on = event.target.checked;
              if (on && !confirm(T.confirmAutoOn)) return;

              void run(() => api.saveSetting("stream.auto_mode", String(on)), on ? T.autoIsOn : T.autoIsOff);
            }}
          />
          <span className="switch-track" aria-hidden="true" />
          {T.automation}
        </label>
        <ActionMenu label={T.actions} actions={actions} busy={busy || checking} />
      </div>
    </section>
  );
}

/** The day's occasional actions; the ones that spend money or discard the day ask first. */
function menuActions({
  data,
  run,
  checking,
  onCheckPlaylist,
}: Pick<SlateProps, "data" | "run" | "checking" | "onCheckPlaylist">): MenuAction[] {
  const ask = (question: string, act: () => Promise<void>) => () => {
    if (confirm(question)) void act();
  };

  const actions: MenuAction[] = [{ label: checking ? T.checkingPlaylist : T.checkPlaylist, onSelect: onCheckPlaylist }];

  if (!data.event && data.autoMode)
    actions.push({
      label: T.decideNow,
      onSelect: ask(T.confirmDecideNow, () => run(() => api.decideNow(), T.decidedFlash)),
    });

  if (data.actions.skip)
    actions.push({ label: T.skip, onSelect: ask(T.confirmSkip, () => run(() => api.skipToday(), T.skippedFlash)) });

  if (data.actions.startOver)
    actions.push({
      label: T.reset,
      danger: true,
      onSelect: ask(T.confirmReset, () => run(() => api.resetToday(), T.resetFlash)),
    });

  return actions;
}

/** The playing video: time played, full length and what is left. */
function VideoClock({ progress }: { progress: VideoProgress }) {
  const { elapsed, total, left } = progress;
  const share = total ? Math.min(100, Math.round((elapsed / total) * 100)) : null;

  return (
    <div className="video-clock">
      <p className="timecode">
        {duration(elapsed)}
        {total && <span className="timecode-total"> / {duration(total)}</span>}
      </p>
      <p className="video-left">
        {left !== null ? <strong>{T.videoLeft(duration(left))}</strong> : T.videoLengthUnknown}
      </p>
      {share !== null && (
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
          <span style={{ width: `${share}%` }} />
        </div>
      )}
    </div>
  );
}
