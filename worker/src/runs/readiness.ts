/** Whether a run's restream server answers yet; a PROVISIONING run becomes READY once it does. */
import { type Config, getSecret, readConfig } from "../config";
import type { Bindings } from "../env";
import { notice } from "../notices";
import { restreamBackend } from "../restream/backends";
import { logEvent } from "./log";
import { activeRun, getRun, type RunRow } from "./store";

/**
 * The run as it is now: a PROVISIONING run is first checked against its restream server, so callers never see a
 * server that already answers as still installing. Other runs need no configuration read.
 */
export async function readRun(env: Bindings, id: string, config?: Config): Promise<RunRow | null> {
  const run = await getRun(env.DB, id);
  return run && checkReady(env, run, config);
}

/** The unfinished run, if any, checked like `readRun`. */
export async function readActiveRun(env: Bindings, config?: Config): Promise<RunRow | null> {
  const run = await activeRun(env.DB);
  return run && checkReady(env, run, config);
}

/** `run` as it is now: a PROVISIONING run moves to READY when its server answers. */
export async function checkReady(env: Bindings, run: RunRow, config?: Config): Promise<RunRow> {
  if (run.state !== "PROVISIONING") return run;

  return refreshRun(env, config ?? (await readConfig(env.DB)), run);
}

/** Moves PROVISIONING to READY once the run's restream server answers through the tunnel. */
export async function refreshRun(env: Bindings, config: Config, run: RunRow): Promise<RunRow> {
  if (run.state !== "PROVISIONING" || !run.serverId) return run;

  const { url } = config.media;
  const password = await getSecret(env, "media.password");

  if (password && (await restreamBackend.ping({ url, password }))) {
    await env.DB.prepare(
      "UPDATE runs SET state = 'READY', ready_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND state = 'PROVISIONING'",
    )
      .bind(run.id)
      .run();

    await logEvent(env.DB, run.id, "info", notice("run.ready"));
    return (await getRun(env.DB, run.id))!;
  }

  return run;
}
