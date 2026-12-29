/** The HTTP client every endpoint module uses: JSON in and out, API errors turned into `ApiError`. */
import { type Notice, speak, t } from "../i18n";
import { ApiError } from "./errors";

type ErrorBody = { notice?: Notice; error?: string; fieldErrors?: Record<string, string> };

/** `path` with one path segment appended, encoded. */
export const at = (path: string, segment: string) => `${path}/${encodeURIComponent(segment)}`;

/** Fetches `path`; a non-2xx answer throws an `ApiError` worded in the dashboard's language. */
export async function request(path: string, options?: RequestInit) {
  const headers = options?.body ? { "Content-Type": "application/json", ...options.headers } : options?.headers;
  const response = await fetch(path, { ...options, headers });

  if (!response.ok) throw apiError(response.status, await response.json().catch(() => ({})));

  return response;
}

/** The `ApiError` for a non-2xx answer with its JSON body (`{}` when it had none). */
export function apiError(status: number, data: ErrorBody) {
  const message = speak(data.notice) ?? data.error ?? t.common.requestFailed(status);
  return new ApiError(message, data.fieldErrors, status);
}

/** Fetches `path` and reads the JSON answer as `T`. */
export async function getJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await request(path, options);

  return (await response.json()) as T;
}

/** Sends `body` as JSON with `method`. */
export function send(path: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown) {
  return request(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

/** Sends `body` as JSON with `method` and reads the JSON answer as `T`. */
export function sendJson<T>(path: string, method: "POST" | "PUT" | "PATCH", body?: unknown): Promise<T> {
  return getJson<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

/** `path` with `?name=value` when the value is set. */
export function withQuery(path: string, name: string, value: string | null | undefined) {
  return value ? `${path}?${name}=${encodeURIComponent(value)}` : path;
}
