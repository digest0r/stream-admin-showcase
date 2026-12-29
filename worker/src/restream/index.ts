/**
 * The restream of a run: the backend object with its failover file, playlist and outputs.
 * The HTTP routes and the automation use the same lifecycle; the media server sits behind the port in `backend.ts`.
 */
import { type Config, getSecret } from "../config";
import type { Bindings } from "../env";
import { failure, type Notice, notice, noticeText } from "../notices";
import { getRun, logEvent, type RunRow, recordRestreamId, recordVerifiedOutputs } from "../runs";
import { destinationsFor } from "../stream-keys/destinations";
import { RestreamBackendError, type RestreamServer } from "./backend";
import { restreamBackend as backend } from "./backends";

export { RestreamBackendError } from "./backend";

export type SetupInput = { playlistFileId?: string; failoverFileId?: string };

export type SetupSummary = {
  restreamId: string;
  added: number;
  updated: number;
  skipped: number;
  removed: number;
  failed: number;
  usableKeys: number;
  notes: string[];
};

/** The summary plus the stream keys whose output the restream now holds (ids only, never the keys). */
export type SetupResult = SetupSummary & { acceptedKeyIds: string[] };

export type PlayResult = { ok: boolean; message: string; notice: Notice };
type Sleep = (ms: number) => Promise<void>;

export type OpenResult =
  | { ok: true; restream: Restream }
  | { ok: false; status: 404 | 409 | 422; error: string; notice: Notice };

/** How long after a play command the playlist is checked for a playing file. */
export const PLAY_VERIFY_MS = 10_000;

const played = (ok: boolean, item: Notice): PlayResult => ({ ok, message: noticeText(item), notice: item });
const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Restream {
  constructor(
    private readonly env: Bindings,
    readonly run: RunRow,
    private readonly server: RestreamServer,
    private readonly key: string,
  ) {}

  private log(level: "info" | "warn" | "error", item: Notice) {
    return logEvent(this.env.DB, this.run.id, level, item);
  }

  private find() {
    return backend.find(this.server, this.key);
  }

  /**
   * Ensures the restream, failover file and playlist, then syncs outputs from the day's active and used stream keys.
   * Outputs are created disabled; enabling is a separate step. Live outputs are never touched.
   */
  async setup(input: SetupInput): Promise<SetupResult> {
    const { env, server, key, run } = this;
    const notes: Notice[] = [];
    let state = await this.find();
    const restreamId = state?.id ?? (await backend.create(server, key));
    await this.log("info", notice(state ? "restream.found" : "restream.created", { key }));
    await recordRestreamId(env.DB, run.id, restreamId);

    if (input.failoverFileId && state?.failoverFileId !== input.failoverFileId) {
      await backend.setFailoverFile(server, key, input.failoverFileId);
      await this.log("info", notice("restream.failover_set"));
    }

    if (input.playlistFileId && !state?.queue.some((file) => file.fileId === input.playlistFileId)) {
      await backend.requestPlaylist(server, key, input.playlistFileId);
      await this.log("info", notice("restream.playlist_requested"));
    }

    const wanted = await this.wantedOutputs(notes);
    state = await this.find();
    const existing = new Map((state?.outputs ?? []).map((output) => [output.dst, output]));

    const summary: SetupResult = {
      restreamId,
      added: 0,
      updated: 0,
      skipped: 0,
      removed: 0,
      failed: 0,
      usableKeys: wanted.length,
      notes: notes.map(noticeText),
      acceptedKeyIds: [],
    };

    for (const output of wanted) {
      const match = existing.get(output.dst);

      if (match?.enabled) {
        summary.skipped++;
        summary.acceptedKeyIds.push(output.keyId);
        continue;
      }

      try {
        await backend.setOutput(server, key, output, match?.id);

        if (match) summary.updated++;
        else summary.added++;

        summary.acceptedKeyIds.push(output.keyId);
      } catch (error) {
        summary.failed++;

        // The destination contains the stream key: never log it.
        await this.log(
          "error",
          notice("restream.output_failed", {
            label: output.label,
            detail: (error as Error).message.replace(output.dst, "[output]"),
          }),
        );
      }
    }

    const wantedDsts = new Set(wanted.map((output) => output.dst));

    for (const output of state?.outputs ?? []) {
      if (wantedDsts.has(output.dst) || output.enabled) continue;

      try {
        await backend.removeOutput(server, key, output.id);
        summary.removed++;
      } catch {
        summary.failed++;
      }
    }

    for (const note of notes) await this.log("warn", note);
    const { added, updated, skipped, removed, failed } = summary;
    await this.log("info", notice("restream.synced", { added, updated, skipped, removed, failed }));
    return summary;
  }

  /** One output per active or used stream key of the run's date. */
  private async wantedOutputs(notes: Notice[]) {
    const { destinations, unreadable } = await destinationsFor(this.env, this.run.date);
    for (const key of unreadable) notes.push(notice("restream.key_unreadable", key));
    if (destinations.length === 0) notes.push(notice("restream.no_keys", { date: this.run.date }));
    return destinations;
  }

  /**
   * What the dashboard shows. Output destinations contain the stream key, so only labels and state leave the Worker;
   * `keyId` names the day's key whose destination the output is, `null` for an output no key of the day matches.
   */
  async status() {
    const state = await this.find();
    if (!state) return { restream: false as const };

    const { destinations } = await destinationsFor(this.env, this.run.date);
    const keyByDst = new Map(destinations.map((destination) => [destination.dst, destination.keyId]));

    return {
      restream: true as const,
      failoverFileId: state.failoverFileId,
      queue: state.queue,
      playing: state.playing,
      outputs: state.outputs.map((output) => ({
        id: output.id,
        label: output.label ?? "output",
        enabled: output.enabled,
        keyId: keyByDst.get(output.dst) ?? null,
      })),
    };
  }

  /** False when the restream is not set up yet. */
  async setOutputsEnabled(enabled: boolean): Promise<boolean> {
    if (!(await this.find())) return false;

    await backend.setOutputsEnabled(this.server, this.key, enabled);
    await this.log("info", notice(enabled ? "restream.outputs_enabled" : "restream.outputs_disabled"));
    return true;
  }

  /**
   * Removes one output that belongs to none of the day's keys (left over from an earlier key or added by hand on the
   * server). An output of a day's key stays: changing or disabling the key is how that one goes.
   */
  async removeStrayOutput(outputId: string): Promise<Notice | null> {
    const state = await this.find();
    const output = state?.outputs.find((candidate) => candidate.id === outputId);
    if (!output) return notice("restream.output_not_found");

    const { destinations } = await destinationsFor(this.env, this.run.date);
    if (destinations.some((destination) => destination.dst === output.dst)) return notice("restream.output_has_key");

    await backend.removeOutput(this.server, this.key, output.id);
    await this.log("info", notice("restream.output_removed", { label: output.label ?? "output" }));

    return null;
  }

  /**
   * Plays the file (default: first in the queue) and checks PLAY_VERIFY_MS later that something is playing.
   * The server accepts a play command it cannot carry out yet, for example while the file is still downloading.
   */
  async play(fileId?: string, sleep: Sleep = realSleep): Promise<PlayResult> {
    const state = await this.find();
    if (!state) return played(false, notice("restream.not_set_up"));

    const target = fileId ?? state.queue[0]?.fileId;
    if (!target) return played(false, notice("restream.playlist_empty"));

    const accepted = await backend.playFile(this.server, this.key, target);

    if (accepted !== true) {
      const cause = notice(accepted === false ? "restream.not_in_playlist" : "restream.not_found");
      await this.log("warn", notice("restream.play_refused", { cause }));
      return played(false, cause);
    }

    await sleep(PLAY_VERIFY_MS);
    const playingState = await this.find();

    if (playingState?.playing?.fileId !== target) {
      await this.log("warn", notice("restream.nothing_playing"));
      return played(false, notice("restream.nothing_playing"));
    }

    const enabled = playingState.outputs.filter((output) => output.enabled).length;
    await recordVerifiedOutputs(this.env.DB, this.run.id, enabled);
    await this.log("info", notice("restream.play_verified"));
    return played(true, notice("restream.playing"));
  }

  /** Null when the restream does not exist. */
  async isPlaying(): Promise<boolean | null> {
    const state = await timed("check playback", () => this.find());
    return state && !!state.playing;
  }

  /** Stops falling back to the failover file when the main input drops. Returns how many inputs were disabled. */
  async disableFailover(): Promise<number> {
    const state = await this.find();
    const enabled = state?.failoverInputs.filter((input) => input.enabled) ?? [];
    for (const input of enabled) await backend.disableInput(this.server, this.key, input.id);
    await this.log("info", notice("restream.failover_disabled", { count: enabled.length }));
    return enabled.length;
  }

  async remove(): Promise<void> {
    const state = await this.find();
    if (state) await backend.remove(this.server, this.key);
    await this.log("info", notice(state ? "restream.removed" : "restream.gone"));
  }
}

/** Opens the restream of a READY run. */
export async function openRestream(env: Bindings, config: Config, runId: string): Promise<OpenResult> {
  const run = await getRun(env.DB, runId);
  if (!run) return failure(404, notice("run.not_found"));

  if (run.state !== "READY") return failure(409, notice("media.not_ready", { state: run.state }));

  const { media } = config;
  const password = await getSecret(env, "media.password");
  if (!password) return failure(422, notice("media.no_password"));

  return { ok: true, restream: new Restream(env, run, { url: media.url, password }, media.restreamKey) };
}

/** Names the request and how long it took in its error, so the run's log tells a timeout from a refused request. */
async function timed<T>(request: string, work: () => Promise<T>): Promise<T> {
  const started = Date.now();

  try {
    return await work();
  } catch (error) {
    const detail = `${request}: ${(error as Error).message} (${Date.now() - started} ms)`;
    throw new RestreamBackendError(detail, { cause: error });
  }
}
