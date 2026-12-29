import type { Video } from "../api";
import { t } from "../i18n";
import { missingVideoFields } from "./video";

const V = t.videos;

/** Whether the automation could stream this video, and what it still needs. */
export function VideoStatus({ video }: { video: Video }) {
  const { tone, label } = videoStatus(video);

  return <span className={`video-badge video-badge-${tone}`}>{label}</span>;
}

function videoStatus(video: Video) {
  if (video.hidden) return { tone: "hidden", label: V.hidden };

  const missing = missingVideoFields(video);
  if (missing.length) return { tone: "incomplete", label: V.incomplete(missing.join(", ")) };

  return { tone: "ready", label: V.ready };
}
