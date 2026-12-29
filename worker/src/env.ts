import type { Role } from "./accounts";

export type Bindings = {
  ASSETS: Fetcher;
  DB: D1Database;
  /** Base64 encoded 32-byte AES-GCM key, stored as a Worker secret. */
  MASTER_KEY?: string;
  /** Cloudflare Access application audience (aud claim). */
  ACCESS_AUDIENCE?: string;
  /** e.g. https://team.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** HMAC secret shared with the public form that submits stream keys. */
  INTAKE_SECRET?: string;
  /** Hostname that serves only POST /v1/stream-keys, e.g. intake.example.com. Unset disables intake. */
  INTAKE_HOSTNAME?: string;
  /** Local-only escape hatch set in .dev.vars, never in Cloudflare. */
  DEV_DISABLE_ACCESS?: string;
  /** Local-only: the simulator's stand-in for the Hetzner API. */
  HETZNER_API_URL?: string;
  /** Provided by the scheduled entry point so alert delivery can run alongside the timed rundown. */
  deferAlert?: (delivery: Promise<void>) => void;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: { accessEmail: string; user: string; role: Role; userId: string };
};
