import { useState } from "react";
import { isComplete } from "../../../shared/videos";
import { api, type Video } from "../api";
import { t } from "../i18n";
import { Segmented, useAction, useLoaded, useToastMessage } from "../ui";
import { VideoForm } from "./VideoForm";
import { VideoRow } from "./VideoRow";

type Filter = keyof typeof V.filters;

const V = t.videos;

const FILTERS: Record<Filter, (video: Video) => boolean> = {
  visible: (video) => !video.hidden,
  incomplete: (video) => !video.hidden && !isComplete(video),
  hidden: (video) => video.hidden,
};

export function Videos() {
  const { value: videos, setValue: setVideos, error } = useLoaded(() => api.videos().then((list) => list.videos), []);
  const [editing, setEditing] = useState<Video | "new" | null>(null);
  const [filter, setFilter] = useState<Filter>("visible");
  const { busy, run, saved } = useAction();
  useToastMessage(error);

  function store(video: Video) {
    setVideos((current) =>
      [...(current ?? []).filter(({ id }) => id !== video.id), video].sort((a, b) =>
        a.name.localeCompare(b.name, t.locale),
      ),
    );
  }

  function toggleHidden(video: Video) {
    void run(async () => store((await api.setVideoHidden(video.id, !video.hidden)).video), t.common.saved);
  }

  const shown = videos?.filter(FILTERS[filter]) ?? [];

  return (
    <section className="page page-wide">
      <h1 className="page-title">{V.title}</h1>
      <p className="page-lead">{V.lead}</p>
      {!videos && !error && <p className="loading">{V.loading}</p>}
      {videos && (
        <>
          <div className="schedule-toolbar">
            <Segmented
              label={V.filter}
              value={filter}
              onChange={setFilter}
              options={(Object.keys(FILTERS) as Filter[]).map((id) => ({
                value: id,
                label: `${V.filters[id]} (${videos.filter(FILTERS[id]).length})`,
              }))}
            />
            <button type="button" className="primary" disabled={busy} onClick={() => setEditing("new")}>
              {V.add}
            </button>
          </div>
          {shown.length === 0 ? (
            <p className="video-empty">{videos.length ? V.noneShown[filter] : V.empty}</p>
          ) : (
            <div className="table-scroll planning-scroll">
              <table className="planning-table video-table">
                <thead>
                  <tr>
                    <th scope="col">{V.name}</th>
                    <th scope="col">{V.duration}</th>
                    <th scope="col">{t.schedule.files}</th>
                    <th scope="col">{V.status}</th>
                    <th scope="col">{V.note}</th>
                    <th scope="col">{V.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((video) => (
                    <VideoRow
                      key={video.id}
                      video={video}
                      busy={busy}
                      edit={() => setEditing(video)}
                      toggle={() => toggleHidden(video)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {editing && (
        <VideoForm
          key={editing === "new" ? "new" : editing.id}
          video={editing === "new" ? undefined : editing}
          onSaved={(video) => {
            store(video);
            setEditing(null);
            saved(t.common.saved);
          }}
          onCancel={() => setEditing(null)}
        />
      )}
    </section>
  );
}
