/** One request to the media server's HTTP API: bearer auth and a timeout, so a hung server cannot hold the Worker. */
import { RestreamBackendError, type RestreamServer } from "../backend";

type Request = { method?: "GET" | "PUT" | "POST" | "DELETE"; body?: unknown; allow?: number[] };

const TIMEOUT_MS = 8_000;

/** The response, when it succeeded or its status is in `allow`; anything else throws. Never quotes the server's body. */
export async function request(server: RestreamServer, path: string, options: Request = {}): Promise<Response> {
  const { method = "GET", body, allow = [] } = options;

  const response = await fetch(`${server.url}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${server.password}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok && !allow.includes(response.status))
    throw new RestreamBackendError(`Media server HTTP ${response.status}`);

  return response;
}
