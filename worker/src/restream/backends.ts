/** Picks the restream backend. The only place that names the adapter; another media server is one more adapter here. */
import type { RestreamBackend } from "./backend";
import { mediaServerBackend } from "./media-server";

export const restreamBackend: RestreamBackend = mediaServerBackend;
