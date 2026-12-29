/**
 * The restream backend port: what the restream module asks of the media server on the rented machine. An adapter maps
 * these operations to one product's API; nothing outside `restream/` and `runs/` sees it.
 */

export type RestreamServer = { url: string; password: string };

export type PlaylistFile = { fileId: string; name: string };

export type RestreamState = {
  id: string;
  failoverFileId: string | null;
  failoverInputs: { id: string; enabled: boolean }[];
  queue: PlaylistFile[];
  /** The file that is really playing now, by the server's own evidence. */
  playing: PlaylistFile | null;
  outputs: { id: string; dst: string; enabled: boolean; label: string | null }[];
};

export type OutputInput = { dst: string; label: string; previewUrl: string };

export type RestreamBackend = {
  /** Whether a password is safe to store and to write into the boot script. */
  passwordOk(password: string): boolean;
  /** The rule `passwordOk` checks, in words, for the settings screen. */
  readonly passwordRule: string;
  /**
   * Shell lines that install the backend and set its password, run before the tunnel starts.
   * Throws when an input could break out of the script.
   */
  bootScript(input: { password: string; image: string }): string;
  /** True once the backend answers and can take work. */
  ping(server: RestreamServer): Promise<boolean>;
  /** The restream for `key`, or null when there is none. */
  find(server: RestreamServer, key: string): Promise<RestreamState | null>;
  /** Creates the restream for `key` and returns its id. Must be idempotent: overlapping ticks may both call it. */
  create(server: RestreamServer, key: string): Promise<string>;
  setFailoverFile(server: RestreamServer, key: string, fileId: string): Promise<void>;
  /** Asks the server to download a file into the playlist; the file can be played once the download is done. */
  requestPlaylist(server: RestreamServer, key: string, fileId: string): Promise<void>;
  /** Creates (or with `outputId`, updates) one output, disabled. */
  setOutput(server: RestreamServer, key: string, output: OutputInput, outputId?: string): Promise<void>;
  removeOutput(server: RestreamServer, key: string, outputId: string): Promise<void>;
  setOutputsEnabled(server: RestreamServer, key: string, enabled: boolean): Promise<void>;
  /** `true`: accepted, `false`: file not in the playlist, `null`: restream gone. Accepted does not mean playing. */
  playFile(server: RestreamServer, key: string, fileId: string): Promise<boolean | null>;
  disableInput(server: RestreamServer, key: string, inputId: string): Promise<void>;
  remove(server: RestreamServer, key: string): Promise<void>;
};

export class RestreamBackendError extends Error {}
