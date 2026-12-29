/** The hard stop (ADR-0004): servers past their `expires` label are deleted, whatever the database says. */
import { reportAlert } from "../alerts";
import { getSecret } from "../config";
import type { Bindings } from "../env";
import { notice } from "../notices";
import {
  deleteServer,
  HetznerError,
  hetznerApi,
  listRestreamServers,
  type ManagedServer,
} from "../server-host/hetzner";
import { getRun, logEvent, teardownRun } from "./index";

/** While no server can exist, the sweep runs on every SWEEP_IDLE_EVERY_MIN-th minute only (ADR-0004). */
export const SWEEP_IDLE_EVERY_MIN = 10;

const RECENTLY_ENDED_MS = 60 * 60_000;

/** Hard stop: delete every role=restream server whose expires label has passed, whatever the day's state says. */
export async function sweepExpired(env: Bindings, now: number, sleep: (ms: number) => Promise<void>): Promise<number> {
  const date = new Date(now).toISOString().slice(0, 10);
  const check = await checkServers(env, date, sleep);
  if (!check) return 0;

  let swept = 0;

  for (const server of check.servers) {
    const expires = Number(server.labels.expires);
    if (!Number.isFinite(expires) || expires * 1000 > now) continue;

    const id = server.id;

    try {
      await deleteServer(check.api, id);
    } catch (error) {
      const reason = sweepReason(error);
      console.error(`sweep delete failed: ${id} (${reason})`);
      await reportAlert(env, `sweep-delete:${id}:${date}`, notice("alert.sweep_delete_failed", { id, reason }), date);
      continue;
    }

    swept++;

    try {
      await finishExpired(env, server, date);
    } catch {
      console.error(`sweep run update failed: ${id}`);
      await reportAlert(env, `sweep-update:${id}:${date}`, notice("alert.sweep_update_failed", { id }), date);
    }
  }

  return swept;
}

/**
 * Whether this tick should ask Hetzner for expired servers: every minute while a run is not finished or one ended
 * within the last hour (a failed teardown or a failed creation may have left a server), otherwise every tenth minute.
 */
export async function sweepDue(db: D1Database, nowMs: number): Promise<boolean> {
  if (new Date(nowMs).getUTCMinutes() % SWEEP_IDLE_EVERY_MIN === 0) return true;

  const row = await db
    .prepare(
      "SELECT EXISTS (SELECT 1 FROM runs WHERE state NOT IN ('DONE', 'FAILED')) OR EXISTS (SELECT 1 FROM runs WHERE ended_at > ?) AS due",
    )
    .bind(new Date(nowMs - RECENTLY_ENDED_MS).toISOString())
    .first<{ due: number }>();

  return !!row?.due;
}

/** Retry only the read phase. Never replay a deletion or run update as part of a check retry. */
async function checkServers(env: Bindings, date: string, sleep: (ms: number) => Promise<void>) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    let token: string | null = null;

    try {
      token = await getSecret(env, "hetzner.api_token");
      if (!token) return null;

      const api = hetznerApi(env, token);
      return { api, servers: await listRestreamServers(api) };
    } catch (error) {
      const reason = token ? sweepReason(error) : "credentials";
      console.error(`sweep check failed: attempt ${attempt} (${reason})`);

      if (attempt === 1) await sleep(2000);
      else await reportAlert(env, `sweep:${date}`, notice("alert.sweep_failed", { reason }), date);
    }
  }

  return null;
}

function sweepReason(error: unknown): string {
  if (error instanceof HetznerError) return `HTTP ${error.status}`;

  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timeout";

  return "connection";
}

async function finishExpired(env: Bindings, server: ManagedServer, date: string) {
  const runId = server.labels.run;
  const run = runId ? await getRun(env.DB, runId) : null;

  if (run) {
    await logEvent(env.DB, run.id, "warn", notice("auto.hard_stop", { id: server.id }));
    const result = await teardownRun(env, run.id, notice("teardown.expired"));
    if (!result.ok) return;
  }

  await reportAlert(
    env,
    `hard-stop:${server.id}`,
    notice("auto.hard_stop", { id: server.id }),
    run?.date ?? date,
    run?.id,
  );
}
