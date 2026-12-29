/** A request and a response as plain data, so the simulated services run behind Node's server and inside the tests. */

export type SimRequest = { method: string; path: string; authorization?: string; body?: string };

export type SimResponse = { status: number; body?: unknown };

export const json = (status: number, body?: unknown): SimResponse => ({ status, body });

/** The JSON body of a request; an empty object when there is none. */
export function readBody<T>(request: SimRequest): Partial<T> {
  return request.body ? (JSON.parse(request.body) as Partial<T>) : {};
}
