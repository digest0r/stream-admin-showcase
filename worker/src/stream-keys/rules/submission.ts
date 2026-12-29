/** A whole form submission: every field checked, errors per field. */
import { type AccountErrorCode, validateAccount } from "./account";
import { type DateErrorCode, STREAM_TIMEZONE, validateDate } from "./date";
import { type UrlErrorCode, validateEventUrl } from "./event-url";
import { type KeyErrorCode, validateKey } from "./key";
import { isNetwork, type Network } from "./networks";

export type FieldName = "date" | "network" | "key" | "eventUrl" | "account";

export type ErrorCode = KeyErrorCode | UrlErrorCode | AccountErrorCode | DateErrorCode | "network_required";

export type StreamSubmission = {
  date: string; // YYYY-MM-DD
  network: Network;
  key: string;
  eventUrl: string; // "" when not provided
  account: string;
};

export type ValidationResult =
  | { ok: true; data: StreamSubmission }
  | { ok: false; errors: Partial<Record<FieldName, ErrorCode>> };

export function validateSubmission(
  input: Record<FieldName, string>,
  now: Date = new Date(),
  timeZone: string = STREAM_TIMEZONE,
): ValidationResult {
  const errors: Partial<Record<FieldName, ErrorCode>> = {};

  const date = validateDate(input.date, now, timeZone);
  if (!date.ok) errors.date = date.error;

  const network = isNetwork(input.network) ? input.network : null;
  if (!network) errors.network = "network_required";

  const key = network ? validateKey(network, input.key) : null;
  if (key && !key.ok) errors.key = key.error;

  const eventUrl = validateEventUrl(input.eventUrl);
  if (!eventUrl.ok) errors.eventUrl = eventUrl.error;

  const account = validateAccount(input.account);
  if (!account.ok) errors.account = account.error;

  if (!date.ok || !network || !key?.ok || !eventUrl.ok || !account.ok) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      date: date.value,
      network,
      key: key.value,
      eventUrl: eventUrl.value,
      account: account.value,
    },
  };
}
