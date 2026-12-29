import type { Video } from "../api";
import { t } from "../i18n";
import { ActionMenu } from "../ui";
import { VideoStatus } from "./VideoStatus";
import { formatDuration, VideoLinks } from "./video";

type Props = { video: Video; busy: boolean; edit: () => void; toggle: () => void };

const V = t.videos;

export function VideoRow({ video, busy, edit, toggle }: Props) {
  return (
    <tr>
      <th scope="row" title={video.name}>
        {video.name}
      </th>
      <td className="mono">{formatDuration(video.durationSeconds)}</td>
      <td>
        <VideoLinks video={video} />
      </td>
      <td>
        <VideoStatus video={video} />
      </td>
      <td className="video-note" title={video.note ?? undefined}>
        {video.note ?? "—"}
      </td>
      <td>
        <ActionMenu
          label={V.videoActions(video.name)}
          busy={busy}
          actions={[
            { label: V.edit, onSelect: edit },
            { label: video.hidden ? V.unhide : V.hide, onSelect: toggle },
          ]}
        />
      </td>
    </tr>
  );
}
