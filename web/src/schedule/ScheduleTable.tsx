import type { ScheduleView, Video } from "../api";
import { t } from "../i18n";
import { ScheduleRow } from "./ScheduleRow";

const S = t.schedule;

/**
 * One row per day of the month, without the days before today when `hidePast`; loading until both the month and the
 * video library are in.
 */
export function ScheduleTable({
  view,
  videos,
  hidePast,
}: {
  view: ScheduleView | null;
  videos: Video[] | null;
  hidePast: boolean;
}) {
  if (!view || !videos) return <p className="loading">{S.loading}</p>;

  const videoById = new Map(videos.map((video) => [video.id, video]));
  const available = videos.filter((video) => !video.hidden);

  return (
    <>
      <p className="field-help schedule-count-note">{S.countsNote}</p>
      <div className="table-scroll planning-scroll">
        <table className="planning-table schedule-table">
          <colgroup>
            <col className="schedule-col-date" />
            <col className="schedule-col-video" />
            <col className="schedule-col-duration" />
            <col className="schedule-col-state" />
            <col className="schedule-col-files" />
            <col className="schedule-col-count" span={2} />
            <col className="schedule-col-note" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{S.date}</th>
              <th scope="col">{S.video}</th>
              <th scope="col">{t.videos.duration}</th>
              <th scope="col">{S.state}</th>
              <th scope="col">{S.files}</th>
              <th scope="col">{S.submitted}</th>
              <th scope="col">{S.enabled}</th>
              <th scope="col">{t.videos.note}</th>
            </tr>
          </thead>
          <tbody>
            {/* Keep edits and in-flight saves mounted while past days are hidden. */}
            {view.days.map((day) => (
              <ScheduleRow
                key={day.date}
                day={day}
                today={view.today}
                hidden={hidePast && day.date < view.today}
                initialVideo={day.videoId ? videoById.get(day.videoId) : undefined}
                videos={available}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
