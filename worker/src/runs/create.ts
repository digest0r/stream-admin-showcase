/** Ordering a run's server: secrets, server type and location fallbacks, the boot script, the first log lines. */
import { type Config, HETZNER_IDENTIFIER, requireSecrets } from "../config";
import type { Bindings } from "../env";
import { tunnelBootScript } from "../ingress/cloudflare-tunnel";
import { failure, type Notice, notice, noticeText, storeNotice } from "../notices";
import { buildUserData } from "../provision/cloud-init";
import { restreamBackend } from "../restream/backends";
import { createServer, ensureClosedFirewall, HetznerError, hetznerApi, listServerTypes } from "../server-host/hetzner";
import { logEvent } from "./log";
import { getRun, type RunRow } from "./store";

export type RunOverrides = { serverType?: string; location?: string };

export type CreateRunResult =
  | { ok: true; run: RunRow }
  /** `runId`: the run was claimed and then failed, so a server may have been attempted. */
  | { ok: false; status: 409 | 422 | 502; error: string; notice: Notice; runId?: string };

export async function createRun(
  env: Bindings,
  config: Config,
  date: string,
  overrides: RunOverrides,
  user: string,
): Promise<CreateRunResult> {
  // Alerting on a failed creation is the caller's policy: the automation alerts in its own way.
  for (const value of [overrides.serverType, overrides.location]) {
    if (value !== undefined && !HETZNER_IDENTIFIER.test(value)) return failure(422, notice("run.invalid_override"));
  }

  const { hetzner, media } = config;
  const secrets = await requireSecrets(env, "hetzner.api_token", "media.password", "cloudflare.tunnel_token");
  if (!secrets.ok) return secrets;

  const api = hetznerApi(env, secrets.values["hetzner.api_token"]);

  const serverTypes = overrides.serverType ? [overrides.serverType] : [hetzner.serverType, ...hetzner.fallbacks];
  const locations = overrides.location ? [overrides.location] : hetzner.locations;
  if (locations.length === 0) return failure(422, notice("run.no_locations"));

  let userData: string;

  try {
    userData = buildUserData({
      backendScript: restreamBackend.bootScript({ password: secrets.values["media.password"], image: media.image }),
      ingressScript: tunnelBootScript(secrets.values["cloudflare.tunnel_token"]),
    });
  } catch (error) {
    return failure(422, notice("run.provision_invalid", { detail: (error as Error).message }));
  }

  // Claim the single active-run slot before spending money: the unique index makes a second claim fail.
  const id = crypto.randomUUID();

  const expiresAtEpoch = Math.floor(Date.now() / 1000) + hetzner.maxHours * 3600;

  try {
    await env.DB.prepare(
      "INSERT INTO runs (id, date, state, expires_at, created_by, verified_output_count) VALUES (?, ?, 'PROVISIONING', ?, ?, 0)",
    )
      .bind(id, date, new Date(expiresAtEpoch * 1000).toISOString(), user)
      .run();
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE")) return failure(409, notice("run.already_active"));

    throw error;
  }

  await logEvent(env.DB, id, "info", notice("run.created", { user, date }));

  const fail = async (item: Notice, status: 422 | 502 = 502): Promise<CreateRunResult> => {
    await env.DB.prepare(
      "UPDATE runs SET state = 'FAILED', ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), outcome = ?, outcome_notice = ? WHERE id = ?",
    )
      .bind(noticeText(item).slice(0, 500), storeNotice(item), id)
      .run();

    await logEvent(env.DB, id, "error", item);
    return { ...failure(status, item), runId: id };
  };

  try {
    const catalog = await listServerTypes(api);

    const prices = new Map(
      catalog.flatMap((type) =>
        type.locations.map((location) => [`${type.name}@${location.name}`, location.hourly] as const),
      ),
    );

    // Skip combinations the catalog says are not offered; Hetzner is still the final judge.
    const offered = serverTypes.filter((type) => locations.some((location) => prices.has(`${type}@${location}`)));

    if (offered.length === 0) return await fail(notice("run.not_offered"), 422);

    const firewallId = await ensureClosedFirewall(api);
    const name = `restream-${date.replaceAll("-", "")}-${id.slice(0, 6)}`;

    const result = await createServer(api, {
      name,
      serverTypes: offered,
      locations,
      image: hetzner.image,
      userData,
      firewallId,
      prices,
      labels: { role: "restream", managed_by: "stream-admin", run: id, expires: String(expiresAtEpoch) },
    });

    for (const attempt of result.attempts)
      await logEvent(
        env.DB,
        id,
        "warn",
        notice("run.attempt_failed", { type: attempt.serverType, location: attempt.location, detail: attempt.error }),
      );

    if (!result.server) return await fail(notice("run.no_server"));

    const server = result.server;

    await env.DB.prepare(
      "UPDATE runs SET server_id = ?, server_type = ?, location = ?, server_ip = ?, hourly_price = ? WHERE id = ?",
    )
      .bind(String(server.id), server.serverType, server.location, server.ip, server.hourly, id)
      .run();

    await logEvent(
      env.DB,
      id,
      "info",
      notice("run.server_created", { id: server.id, type: server.serverType, location: server.location }),
    );
  } catch (error) {
    if (error instanceof HetznerError) return await fail(notice("hetzner.error", { detail: error.message }));

    console.error((error as Error).message);
    return await fail(notice("run.create_unexpected"));
  }

  return { ok: true, run: (await getRun(env.DB, id))! };
}
