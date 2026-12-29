/** The Hetzner Cloud API: the catalog, servers and the closed firewall. */
import type { Bindings } from "../env";

export type ServerTypeInfo = {
  name: string;
  description: string;
  cores: number;
  memory: number;
  disk: number;
  architecture: string;
  /** Locations where the type is offered, with the hourly gross price in euro. */
  locations: { name: string; hourly: number }[];
};

export type LocationInfo = { name: string; city: string; country: string };

type RawServerType = {
  name: string;
  description: string;
  cores: number;
  memory: number;
  disk: number;
  architecture: string;
  deprecated?: boolean | null;
  deprecation?: unknown;
  prices?: { location: string; price_hourly: { gross: string } }[];
  locations?: { name: string; deprecation?: unknown }[];
};

export type CreatedServer = { id: number; ip: string | null; serverType: string; location: string; hourly: number };

export type CreateAttempt = { serverType: string; location: string; error: string };
export type ManagedServer = { id: number; labels: Record<string, string> };

/** The account to act on. `baseUrl` differs from the real API only in local development (the simulator). */
export type HetznerApi = { token: string; baseUrl: string };

export class HetznerError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

const FIREWALL_NAME = "stream-admin-restream";

/** Error codes that mean "this type/location combination will not work, try the next one". */
const RETRYABLE = new Set(["resource_unavailable", "placement_error", "unsupported_error", "resource_limit_exceeded"]);

export const hetznerApi = (env: Bindings, token: string): HetznerApi => ({
  token,
  baseUrl: env.HETZNER_API_URL || "https://api.hetzner.cloud/v1",
});

/** x86 (the media server image is amd64), not deprecated, with the locations it is sold in. */
export async function listServerTypes(api: HetznerApi): Promise<ServerTypeInfo[]> {
  const data = await call<{ server_types: RawServerType[] }>(api, "/server_types?per_page=50");

  return data.server_types
    .filter((type) => type.architecture === "x86" && !type.deprecated && !type.deprecation)
    .map((type) => {
      const blocked = new Set(
        (type.locations ?? []).filter((location) => location.deprecation).map((location) => location.name),
      );

      return {
        name: type.name,
        description: type.description,
        cores: type.cores,
        memory: type.memory,
        disk: type.disk,
        architecture: type.architecture,
        locations: (type.prices ?? [])
          .filter((price) => !blocked.has(price.location))
          .map((price) => ({ name: price.location, hourly: Number(price.price_hourly.gross) })),
      };
    })
    .filter((type) => type.locations.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listLocations(api: HetznerApi): Promise<LocationInfo[]> {
  const data = await call<{ locations: LocationInfo[] }>(api, "/locations");
  return data.locations.map(({ name, city, country }) => ({ name, city, country }));
}

/** A Cloud Firewall with no inbound rules: the media server is reachable only through the outbound Cloudflare Tunnel. */
export async function ensureClosedFirewall(api: HetznerApi): Promise<number> {
  const found = await call<{ firewalls: { id: number }[] }>(api, `/firewalls?name=${FIREWALL_NAME}`);
  if (found.firewalls[0]) return found.firewalls[0].id;

  const created = await call<{ firewall: { id: number } }>(api, "/firewalls", {
    method: "POST",
    body: JSON.stringify({ name: FIREWALL_NAME, rules: [], labels: { managed_by: "stream-admin" } }),
  });

  return created.firewall.id;
}

/** Tries every type in every location (the preferred type everywhere, then the next type). */
export async function createServer(
  api: HetznerApi,
  options: {
    name: string;
    serverTypes: string[];
    locations: string[];
    image: string;
    userData: string;
    labels: Record<string, string>;
    firewallId: number;
    prices: Map<string, number>;
  },
): Promise<{ server: CreatedServer; attempts: CreateAttempt[] } | { server: null; attempts: CreateAttempt[] }> {
  const attempts: CreateAttempt[] = [];

  for (const serverType of options.serverTypes) {
    for (const location of options.locations) {
      try {
        const data = await call<{ server: { id: number; public_net?: { ipv4?: { ip?: string } } } }>(api, "/servers", {
          method: "POST",
          body: JSON.stringify({
            name: options.name,
            server_type: serverType,
            location,
            image: options.image,
            user_data: options.userData,
            labels: options.labels,
            firewalls: [{ firewall: options.firewallId }],
            public_net: { enable_ipv4: true, enable_ipv6: false },
            start_after_create: true,
          }),
        });

        return {
          server: {
            id: data.server.id,
            ip: data.server.public_net?.ipv4?.ip ?? null,
            serverType,
            location,
            hourly: options.prices.get(`${serverType}@${location}`) ?? 0,
          },
          attempts,
        };
      } catch (error) {
        if (!(error instanceof HetznerError) || !(RETRYABLE.has(error.code) || error.status >= 500)) throw error;

        attempts.push({ serverType, location, error: `${error.code}: ${error.message}` });
      }
    }
  }

  return { server: null, attempts };
}

/** Returns true when the server is gone (deleted now, or already absent). */
export async function deleteServer(api: HetznerApi, id: number): Promise<boolean> {
  try {
    await call(api, `/servers/${id}`, { method: "DELETE" });
    return true;
  } catch (error) {
    if (error instanceof HetznerError && error.status === 404) return true;

    throw error;
  }
}

export async function getServerState(
  api: HetznerApi,
  id: number,
): Promise<{ status: string; ip: string | null } | null> {
  try {
    const data = await call<{ server: { status: string; public_net?: { ipv4?: { ip?: string } } } }>(
      api,
      `/servers/${id}`,
    );

    return { status: data.server.status, ip: data.server.public_net?.ipv4?.ip ?? null };
  } catch (error) {
    if (error instanceof HetznerError && error.status === 404) return null;

    throw error;
  }
}

/** Servers this app created (label role=restream), for the expiry sweep. */
export async function listRestreamServers(api: HetznerApi): Promise<ManagedServer[]> {
  const data = await call<{ servers: { id: number; labels?: Record<string, string> }[] }>(
    api,
    `/servers?label_selector=${encodeURIComponent("role=restream")}&per_page=50`,
  );

  return data.servers.map((server) => ({ id: server.id, labels: server.labels ?? {} }));
}

async function call<T>(api: HetznerApi, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${api.baseUrl}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${api.token}`, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(15_000),
  });

  if (response.status === 204) return undefined as T;

  const data = (await response.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };

  if (!response.ok)
    throw new HetznerError(
      data.error?.message ?? `Hetzner request failed (${response.status})`,
      response.status,
      data.error?.code ?? "unknown",
    );

  return data as T;
}
