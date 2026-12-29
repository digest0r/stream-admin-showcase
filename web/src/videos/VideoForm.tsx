import { api, type Video } from "../api";
import { t } from "../i18n";
import { FormDialog } from "../ui";
import { formatDuration } from "./video";

const V = t.videos;

export function VideoForm({
  video,
  onSaved,
  onCancel,
}: {
  video?: Video;
  onSaved: (video: Video) => void;
  onCancel: () => void;
}) {
  async function submit(form: FormData) {
    const duration = String(form.get("duration")).trim();
    let durationSeconds: number | null = null;

    if (duration) {
      const parts = /^(?:(\d+):)?([0-5]?\d):([0-5]\d)$/.exec(duration);
      if (!parts) throw new Error(V.durationInvalid);

      durationSeconds = Number(parts[1] ?? 0) * 3600 + Number(parts[2]) * 60 + Number(parts[3]);
      if (!Number.isSafeInteger(durationSeconds) || durationSeconds <= 0) throw new Error(V.durationInvalid);
    }

    const result = await api.saveVideo(
      {
        name: String(form.get("name")),
        durationSeconds,
        videoLink: String(form.get("videoLink")),
        failoverLink: String(form.get("failoverLink")),
        note: String(form.get("note")),
      },
      video?.id,
    );

    onSaved(result.video);
  }

  return (
    <FormDialog title={video ? V.editTitle : V.add} onClose={onCancel} onSubmit={submit}>
      <p className="field-help">{V.formHelp}</p>
      <div className="video-fields">
        <label className="field">
          <span className="field-label">{V.name}</span>
          <input name="name" required maxLength={250} defaultValue={video?.name} />
        </label>
        <label className="field">
          <span className="field-label">{V.durationInput}</span>
          <input
            name="duration"
            placeholder="00:00:00"
            defaultValue={video?.durationSeconds ? formatDuration(video.durationSeconds) : ""}
          />
        </label>
        <label className="field">
          <span className="field-label">{V.videoLinkInput}</span>
          <input name="videoLink" maxLength={2000} defaultValue={video?.videoLink ?? ""} />
        </label>
        <label className="field">
          <span className="field-label">{V.failoverLinkInput}</span>
          <input name="failoverLink" maxLength={2000} defaultValue={video?.failoverLink ?? ""} />
        </label>
        <label className="field video-note-field">
          <span className="field-label">{V.note}</span>
          <textarea name="note" rows={3} maxLength={500} defaultValue={video?.note ?? ""} />
        </label>
      </div>
    </FormDialog>
  );
}
