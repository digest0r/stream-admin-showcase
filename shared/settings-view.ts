/**
 * The settings response (`GET /api/settings`), shared by the Worker and the dashboard so its shape cannot drift.
 * The Worker decides what applies; the Setup screen only lays it out.
 */

export type IntegrationId = "schedule" | "hetzner" | "cloudflare" | "media" | "google";

export type IntegrationView = {
  configured: boolean;
  /** Required secrets and settings still unset. */
  missing: string[];
  /** Nothing is required right now (for example Google while the in-app schedule is the source and no logs folder). */
  optional: boolean;
  /** Secrets that apply now, in display order. */
  secrets: string[];
  /** Settings that apply now, in display order. */
  settings: string[];
};

export type SettingsView = {
  values: Record<string, unknown>;
  updatedAt: Record<string, string>;
  secrets: { name: string; hint: string; updatedAt: string }[];
  /** Where each setting is stored: for one stream profile or for the whole instance. */
  scopes: Record<string, "profile" | "instance">;
  integrations: Record<IntegrationId, IntegrationView>;
  rundown: {
    /** Step ids in the order they run. */
    steps: string[];
    defaults: Record<string, number>;
    /** How far from the start time a step may sit, in seconds. */
    limitSeconds: number;
    /** The step by which the server must be ready, and the advised minimum minutes between decision and that step. */
    readyBy: string;
    minLeadMinutes: number;
  };
  alerts: { provider: string; secret: string; setting?: string }[];
};
