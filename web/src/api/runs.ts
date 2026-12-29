/** Server runs, the Hetzner catalog and the restream on a run's server. */
import type { Notice } from "../i18n";
import { getJson, send, sendJson } from "./client";

export type Run = {
  id: string;
  date: string;
  state: "PROVISIONING" | "READY" | "TEARDOWN" | "DONE" | "FAILED";
  serverId: string | null;
  serverType: string | null;
  location: string | null;
  serverIp: string | null;
  hourlyPrice: number | null;
  createdAt: string;
  readyAt: string | null;
  endedAt: string | null;
  deletedAt: string | null;
  expiresAt: string | null;
  outcome: string | null;
  outcomeNotice: Notice | null;
};

export type RunEvent = { id: number; ts: string; level: string; message: string; notice: Notice | null };

export type ServerTypeInfo = {
  name: string;
  description: string;
  cores: number;
  memory: number;
  disk: number;
  locations: { name: string; hourly: number }[];
};

export type Catalog = {
  serverTypes: ServerTypeInfo[];
  locations: { name: string; city: string; country: string }[];
};

export type StreamStatus = {
  restream: boolean;
  failoverFileId?: string | null;
  queue?: { fileId: string; name: string }[];
  playing?: { fileId: string; name: string } | null;
  outputs?: { id: string; label: string; enabled: boolean; keyId: string | null }[];
};

export type SetupSummary = {
  restreamId: string;
  added: number;
  updated: number;
  skipped: number;
  removed: number;
  failed: number;
  notes: string[];
};

export type StreamFiles = { playlistFileId?: string; failoverFileId?: string };

export const runsApi = {
  catalog: () => getJson<Catalog>("/api/hetzner/catalog"),
  runs: () => getJson<{ active: Run | null; runs: Run[] }>("/api/runs"),
  run: (id: string) => getJson<{ run: Run; events: RunEvent[] }>(`/api/runs/${id}`),
  createRun: (body: { date?: string; serverType?: string; location?: string }) => send("/api/runs", "POST", body),
  teardown: (id: string) => send(`/api/runs/${id}/teardown`, "POST", {}),
  streamStatus: (id: string) => getJson<StreamStatus>(`/api/runs/${id}/stream`),
  setupStream: (id: string, files: StreamFiles) =>
    sendJson<SetupSummary>(`/api/runs/${id}/stream/setup`, "POST", files),
  removeOutput: (id: string, outputId: string) => send(`/api/runs/${id}/stream/outputs/${outputId}`, "DELETE"),
  streamAction: (id: string, action: "enable" | "disable" | "play") =>
    send(`/api/runs/${id}/stream/${action}`, "POST", {}),
};
