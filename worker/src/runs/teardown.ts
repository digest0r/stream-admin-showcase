/** Ending a run: delete its server, confirm it is gone, close the run. */
import { reportAlert } from "../alerts";
import { getSecret } from "../config";
import type { Bindings } from "../env";
import { failure, type Notice, notice, noticeText, storeNotice } from "../notices";
import { deleteServer, getServerState, HetznerError, hetznerApi } from "../server-host/hetzner";
import { logEvent } from "./log";
import { getRun, type RunRow } from "./store";

export type TeardownResult =
  | { ok: true; run: RunRow }
  | { ok: false; status: 404 | 409 | 422 | 502; error: string; notice: Notice };

export async function teardownRun(
  env: Bindings,
  runId: string,
  reason: Notice = notice("teardown.manual"),
): Promise<TeardownResult> {
  const run = await getRun(env.DB, runId);
  if (!run) return failure(404, notice("run.not_found"));

  if (run.state === "DONE" || run.state === "FAILED") return { ok: true, run };

  const alertTeardown = () => reportAlert(env, `teardown:${runId}`, notice("alert.teardown_failed"), run.date, run.id);
  const token = await getSecret(env, "hetzner.api_token");

  if (run.serverId && !token) {
    await alertTeardown();
    return failure(422, notice("run.no_token"));
  }

  await env.DB.prepare("UPDATE runs SET state = 'TEARDOWN' WHERE id = ?").bind(runId).run();

  try {
    if (run.serverId) {
      await deleteServer(hetznerApi(env, token!), Number(run.serverId));

      // Confirm it is gone: Hetzner answers 404 for a deleted server.
      const state = await getServerState(hetznerApi(env, token!), Number(run.serverId));

      if (state) {
        await logEvent(env.DB, runId, "warn", notice("run.still_running", { id: run.serverId, status: state.status }));
        await alertTeardown();
        return failure(502, notice("run.shutting_down"));
      }
    }
  } catch (error) {
    const item =
      error instanceof HetznerError
        ? notice("hetzner.error", { detail: error.message })
        : notice("run.delete_unexpected");

    await logEvent(env.DB, runId, "error", item);
    await alertTeardown();
    return failure(502, item);
  }

  await env.DB.prepare(
    "UPDATE runs SET state = 'DONE', ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), outcome = ?, outcome_notice = ? WHERE id = ?",
  )
    .bind(noticeText(reason), storeNotice(reason), runId)
    .run();

  await logEvent(env.DB, runId, "info", notice("run.deleted", { reason }));
  return { ok: true, run: (await getRun(env.DB, runId))! };
}
