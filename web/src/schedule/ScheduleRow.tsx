import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { api, type ScheduleDay, type Video } from "../api";
import { t } from "../i18n";
import { errorText, shortDate, useToast, weekday } from "../ui";
import { formatDuration, missingVideoFields, VideoLinks } from "../videos/video";
import { searchName } from "./format";
import { ScheduleOptions } from "./ScheduleOptions";

const S = t.schedule;

export function ScheduleRow({
  day,
  today,
  hidden,
  initialVideo,
  videos,
}: {
  day: ScheduleDay;
  today: string;
  hidden: boolean;
  initialVideo?: Video;
  videos: Video[];
}) {
  const [video, setVideo] = useState(initialVideo);
  const [draft, setDraft] = useState(initialVideo?.name ?? "");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const flash = useToast();
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const cell = useRef<HTMLDivElement>(null);
  const listId = `schedule-choices-${day.date}`;
  const needle = draft === (video?.name ?? "") ? "" : searchName(draft);
  const options = open ? videos.filter(({ name }) => searchName(name).includes(needle)).slice(0, 8) : [];
  const missing = video ? missingVideoFields(video) : [];
  const warning = videoWarning(video, missing);
  const date = shortDate(day.date);

  function showOptions() {
    if (!busy) setOpen(true);
  }

  async function save(next?: Video) {
    setOpen(false);
    setHighlight(-1);
    if (saving.current) return;

    setDraft(next?.name ?? "");
    setInvalid(false);
    if (next?.id === video?.id) return;

    saving.current = true;
    setBusy(true);

    try {
      await api.assignVideo(day.date, next?.id ?? null);
      setVideo(next);
      flash(t.common.saved, "ok", date);
    } catch (reason) {
      setDraft(video?.name ?? "");
      flash(errorText(reason), "error", date);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function commitDraft() {
    setOpen(false);
    setHighlight(-1);
    if (saving.current || draft === (video?.name ?? "")) return;

    if (!draft.trim()) return void save();

    const matches = videos.filter(({ name }) => searchName(name) === searchName(draft));
    if (matches.length === 1) return void save(matches[0]);

    setInvalid(true);
    flash(S.choose, "error", date);
  }

  function handleKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || busy) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();

      if (!open) {
        setOpen(true);
        setHighlight(event.key === "ArrowDown" ? 0 : -1);
      } else if (options.length) {
        const previous = highlight < 0 ? options.length - 1 : highlight - 1;
        const next = event.key === "ArrowDown" ? highlight + 1 : previous;
        setHighlight((next + options.length) % options.length);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[highlight];

      if (option) void save(option);
      else commitDraft();
    } else if (event.key === "Escape") {
      setOpen(false);
      setHighlight(-1);
      setDraft(video?.name ?? "");
      setInvalid(false);
    }
  }

  return (
    <tr
      hidden={hidden}
      className={warning ? "schedule-blocked" : undefined}
      aria-current={day.date === today ? "date" : undefined}
    >
      <th scope="row">
        <time dateTime={day.date}>{date}</time> <small>{weekday(day.date)}</small>
        {day.date === today && <span className="visually-hidden"> {S.current}</span>}
      </th>
      <td className="schedule-video">
        <div className="schedule-picker" ref={cell}>
          <input
            role="combobox"
            aria-label={S.picker(date)}
            aria-autocomplete="list"
            aria-controls={open ? listId : undefined}
            aria-expanded={open}
            aria-activedescendant={options[highlight] ? `${listId}-${highlight}` : undefined}
            aria-invalid={invalid || undefined}
            autoComplete="off"
            disabled={!videos.length}
            readOnly={busy}
            placeholder={videos.length ? S.search : "—"}
            title={draft || undefined}
            value={draft}
            onFocus={showOptions}
            onClick={showOptions}
            onChange={(event) => {
              setDraft(event.target.value);
              setOpen(true);
              setHighlight(-1);
              setInvalid(false);
            }}
            onBlur={commitDraft}
            onKeyDown={handleKeys}
          />
          {video && (
            <button
              type="button"
              className="ghost schedule-clear"
              aria-label={S.clear}
              title={S.clear}
              disabled={busy}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => void save()}
            >
              ×
            </button>
          )}
        </div>
        {open && (
          <ScheduleOptions
            anchor={cell}
            listId={listId}
            options={options}
            highlight={highlight}
            onPick={(option) => void save(option)}
          />
        )}
      </td>
      <td className="mono">{formatDuration(video?.durationSeconds ?? null)}</td>
      <RowStatus busy={busy} warning={warning} hidden={video?.hidden}>
        {day.status && t.history.days[day.status]}
      </RowStatus>
      <td>{video ? <VideoLinks video={video} /> : "—"}</td>
      <td className="mono schedule-count">{day.submitted}</td>
      <td className="mono schedule-count">{day.enabled ?? "—"}</td>
      <td className="schedule-note" title={video?.note ?? undefined}>
        {video?.note}
      </td>
    </tr>
  );
}

/** Why the automation cannot stream the assigned video, if it cannot. */
function videoWarning(video: Video | undefined, missing: string[]) {
  if (video?.hidden) return S.hiddenVideo;

  if (missing.length) return S.missing(missing.join(", "));

  return undefined;
}

/** The one-line state of a day: the newest thing the scheduler must know, its full text on hover. */
function RowStatus({
  busy,
  warning,
  hidden,
  children,
}: {
  busy: boolean;
  warning?: string;
  hidden?: boolean;
  children: ReactNode;
}) {
  if (busy) return <td className="schedule-state">{t.common.working}</td>;

  if (warning) {
    const text = `${hidden ? t.videos.hidden : S.blocked}: ${warning}`;

    return (
      <td className="schedule-state schedule-state-warning" title={text}>
        {text}
      </td>
    );
  }

  return <td className="schedule-state">{children}</td>;
}
