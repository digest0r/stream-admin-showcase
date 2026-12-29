import { useState } from "react";
import { api } from "../api";
import { t } from "../i18n";
import type { Run } from "./view";

const R = t.restream;

export function Playback({ runId, ready, busy, run }: { runId: string; ready: boolean; busy: boolean; run: Run }) {
  const [files, setFiles] = useState({ playlistFileId: "", failoverFileId: "" });
  const [showFiles, setShowFiles] = useState(false);

  const act = (action: "enable" | "disable" | "play", done: string) => () =>
    void run(() => api.streamAction(runId, action), done);

  return (
    <details className="manual-playback">
      <summary>{R.title}</summary>
      <fieldset className="playback-controls" aria-label={R.title}>
        {!ready && <p className="quiet-text">{R.notReady}</p>}
        <button type="button" disabled={busy || !ready} onClick={act("enable", R.enabled)}>
          {R.enable}
        </button>
        <button type="button" disabled={busy || !ready} onClick={act("play", R.played)}>
          {busy ? t.common.working : R.play}
        </button>
        <button type="button" className="ghost" disabled={busy || !ready} onClick={act("disable", R.disabled)}>
          {R.disable}
        </button>
        <button type="button" className="link" onClick={() => setShowFiles(!showFiles)} aria-expanded={showFiles}>
          {showFiles ? R.hideFiles : R.otherFiles}
        </button>
        {showFiles && (
          <div className="stack">
            <label>
              {R.playlistId}
              <input
                value={files.playlistFileId}
                onChange={(event) => setFiles({ ...files, playlistFileId: event.target.value.trim() })}
              />
            </label>
            <label>
              {R.failoverId}
              <input
                value={files.failoverFileId}
                onChange={(event) => setFiles({ ...files, failoverFileId: event.target.value.trim() })}
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => api.setupStream(runId, files), R.synced)}
            >
              {R.syncWithFiles}
            </button>
          </div>
        )}
      </fieldset>
    </details>
  );
}
