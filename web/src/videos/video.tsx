/** Video helpers shared by the library and the schedule. */
import type { VideoFields } from "../api";
import { t } from "../i18n";
import { duration } from "../ui";

const V = t.videos;

export function formatDuration(seconds: number | null) {
  return seconds === null ? "—" : duration(seconds * 1000);
}

export function missingVideoFields(video: VideoFields) {
  const missing = [];
  if (!video.durationSeconds) missing.push(V.duration);
  if (!video.videoLink) missing.push(V.videoLink);
  if (!video.failoverLink) missing.push(V.failoverLink);
  return missing;
}

export function VideoLinks({ video }: { video: VideoFields }) {
  if (!video.videoLink && !video.failoverLink) return "—";

  return (
    <span className="video-links">
      {video.videoLink && (
        <a href={video.videoLink} target="_blank" rel="noreferrer">
          {V.videoLink}
        </a>
      )}
      {video.failoverLink && (
        <a href={video.failoverLink} target="_blank" rel="noreferrer">
          {V.failoverLink}
        </a>
      )}
    </span>
  );
}
