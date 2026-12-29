/**
 * A rented server from order to deletion: creating one at the simulated Hetzner boots a media server, and deleting it
 * takes the media server away. Until the boot is over the tunnel answers 502, like a real one with nothing behind it.
 */
import { HetznerCloud } from "./hetzner.ts";
import { json, type SimRequest, type SimResponse } from "./http.ts";
import { MediaServer, type MediaServerOptions } from "./media-server.ts";

export type CloudOptions = Omit<MediaServerOptions, "password"> & { bootMs: number };

const HETZNER = "/hetzner/v1";

export class SimulatedCloud {
  readonly hetzner: HetznerCloud;
  private readonly options: CloudOptions;
  private readonly now: () => number;
  private machine: { media: MediaServer; readyAt: number } | null = null;

  constructor(options: CloudOptions, now: () => number = Date.now) {
    this.options = options;
    this.now = now;

    this.hetzner = new HetznerCloud({
      onCreate: (userData) => this.boot(userData),
      onDelete: () => {
        this.machine = null;
      },
    });
  }

  handle(request: SimRequest): SimResponse {
    if (request.path.startsWith(HETZNER))
      return this.hetzner.handle({ ...request, path: request.path.slice(HETZNER.length) });

    if (!this.machine || this.now() < this.machine.readyAt) return json(502, { error: "no server behind the tunnel" });

    return this.machine.media.handle(request);
  }

  /** The password reaches the media server the way it does on a real machine: only through the boot script. */
  private boot(userData: string) {
    const password = /MEDIA_PASSWORD=%s\\n' '([^']+)'/.exec(userData)?.[1];
    if (!password) throw new Error("The boot script sets no media server password");

    const { bootMs, ...media } = this.options;
    this.machine = { media: new MediaServer({ ...media, password }, this.now), readyAt: this.now() + bootMs };
  }
}
