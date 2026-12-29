import { useState } from "react";
import { api } from "../api";
import { t } from "../i18n";
import { useLoaded, useStoredFlag, useToastMessage } from "../ui";
import { MonthNav } from "./MonthNav";
import { ScheduleTable } from "./ScheduleTable";

const S = t.schedule;
const isPast = (today: string) => (day: { date: string }) => day.date < today;

export function Schedule() {
  const [month, setMonth] = useState<string | null>(null);
  const { value: view, error } = useLoaded(() => api.schedule(month), [month]);
  const { value: videos, error: videoError } = useLoaded(() => api.videos().then((list) => list.videos), []);
  const [showPast, setShowPast] = useStoredFlag("schedule.showPastDays", false);

  const shownMonth = month ?? view?.today.slice(0, 7);
  const failure = error ?? videoError;
  useToastMessage(failure);
  const hasAvailable = videos?.some((video) => !video.hidden);

  // Only the current month hides its past days: a past month is all past, and is opened to be looked at.
  const pastCount = view && view.month === view.today.slice(0, 7) ? view.days.filter(isPast(view.today)).length : 0;

  return (
    <section className="page page-wide">
      <h1 className="page-title">{S.title}</h1>
      {view && <p className="page-lead">{view.source === "sheet" ? S.sheetMode : S.databaseMode}</p>}
      {videos && !hasAvailable && (
        <p className="video-empty">
          {videos.length ? S.noAvailableVideos : S.emptyLibrary}{" "}
          <a href="#videos">{videos.length ? S.openLibrary : S.libraryLink}</a>
        </p>
      )}
      {shownMonth && (
        <MonthNav month={shownMonth} onChange={setMonth}>
          {pastCount > 0 && (
            <button type="button" className="ghost" aria-pressed={showPast} onClick={() => setShowPast(!showPast)}>
              {S.showPast(pastCount)}
            </button>
          )}
        </MonthNav>
      )}
      {!failure && (
        <ScheduleTable
          view={view?.month === shownMonth ? view : null}
          videos={videos}
          hidePast={pastCount > 0 && !showPast}
        />
      )}
    </section>
  );
}
