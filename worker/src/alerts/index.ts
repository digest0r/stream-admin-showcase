/**
 * Alerts: which incidents reach the messenger channels, once per incident, with retries. A sent alert can be
 * retracted (deleted again) on the channels that allow it.
 */
import type { Bindings } from "../env";
import { type Notice, type NoticeCode, notice, noticeText } from "../notices";
import { NOTIFIERS, type Notifier, PROVIDERS, type Provider, RETRACTABLE } from "./notifiers";

type Delivery = { incident: string; provider: Provider; message: string; attempts: number };
type Retraction = { incident: string; provider: Provider; message_id: string; retract_attempts: number };

export const isAlertProvider = (value: string): value is Provider => Object.hasOwn(NOTIFIERS, value);
const MAX_ATTEMPTS = 3;
const RETRY_MS = 60_000;

/** Notices outside `alert.*` whose own text is safe to send: it holds no upstream response. */
const ALERT_REASONS = new Set<NoticeCode>([
  "http.no_sheet",
  "restream.no_keys",
  "day.hidden_video",
  "day.incomplete_video",
  "day.no_failover",
  "day.bad_drive_id",
  "day.late_decision",
  "day.server_not_ready",
  "day.play_gave_up",
  "auto.hard_stop",
]);

/** The channels the Setup screen offers: each one's secret and extra setting. */
export const alertChannels = () =>
  PROVIDERS.map((provider) => {
    const { secret, setting } = NOTIFIERS[provider] as { secret: string; setting?: string };
    return setting ? { provider, secret, setting } : { provider, secret };
  });

export async function testAlert(env: Bindings, provider: Provider) {
  const notifier = NOTIFIERS[provider];
  const target = await notifier.target(env);
  if (!target) return "unconfigured";

  return (await notifier.send(target, alertText(notice("alert.test")))).result;
}

/**
 * Alerts that a stream day failed. A reason listed in ALERT_REASONS is sent in its own words; any other is sent as
 * "the automatic stream failed" with the reason's code, so the engine never needs to know which ones are listed.
 */
export function reportDayFailure(env: Bindings, incident: string, reason: Notice, date: string, runId?: string | null) {
  const item = ALERT_REASONS.has(reason.code) ? reason : notice("alert.day_failed", { code: reason.code });
  return reportAlert(env, incident, item, date, runId);
}

/** Queue one alert per incident and provider. Use only safe, application-generated notice parameters here. */
export async function reportAlert(
  env: Bindings,
  incident: string,
  item: Notice,
  date: string,
  runId?: string | null,
): Promise<void> {
  try {
    const targets = await Promise.all(
      PROVIDERS.map(async (provider) => [provider, await NOTIFIERS[provider].target(env)] as const),
    );

    const now = Date.now();

    const message = [`Stream Admin · ${date}`, alertText(item), runId ? `Server run: ${runId}` : ""]
      .filter(Boolean)
      .join("\n");

    const inserts = targets.flatMap(([provider, target]) =>
      target
        ? [
            env.DB.prepare(
              "INSERT OR IGNORE INTO alert_deliveries (incident, provider, message, created_at, next_at) VALUES (?, ?, ?, ?, ?)",
            ).bind(incident, provider, message, now, now),
          ]
        : [],
    );

    if (!inserts.length) return;

    const inserted = await env.DB.batch(inserts);
    if (!inserted.some((result) => result.meta.changes)) return;

    const delivery = deliverDue(env, incident).catch(() => console.error("Could not process alert deliveries"));

    if (env.deferAlert) env.deferAlert(delivery);
    else await delivery;
  } catch {
    console.error("Could not queue an alert");
  }
}

/**
 * Retracts an incident's alert: stops its unsent deliveries and deletes its sent messages on the channels that can
 * (not Slack). A message still being sent is deleted by a later retry once its ID is stored.
 */
export async function retractIncident(env: Bindings, incident: string): Promise<void> {
  try {
    await env.DB.prepare(
      `UPDATE alert_deliveries SET next_at = NULL,
         retract_next_at = CASE WHEN provider IN (SELECT value FROM json_each(?2)) THEN ?3 END, retract_attempts = 0
       WHERE incident = ?1`,
    )
      .bind(incident, JSON.stringify(RETRACTABLE), Date.now())
      .run();

    await retractDue(env, incident);
  } catch {
    console.error("Could not retract an alert");
  }
}

export async function retryAlerts(env: Bindings): Promise<void> {
  try {
    await deliverDue(env);
    await retractDue(env);

    if (new Date().getUTCMinutes() === 0)
      await env.DB.prepare("DELETE FROM alert_deliveries WHERE created_at < ?")
        .bind(Date.now() - 7 * 24 * 60 * 60_000)
        .run();
  } catch {
    console.error("Could not process pending alerts");
  }
}

/** The text sent out. A cause is reduced to its code: upstream error text never leaves for a messenger. */
function alertText(item: Notice): string {
  const params = Object.fromEntries(
    Object.entries(item.params ?? {}).map(([key, value]) => [
      key,
      typeof value === "object" ? value.code : String(value),
    ]),
  );

  if (item.code.startsWith("alert.") || ALERT_REASONS.has(item.code)) return noticeText({ code: item.code, params });

  return `Something went wrong (${item.code}). Check Today for details.`;
}

/** Claim a bounded batch atomically so concurrent Workers cannot send the same pending delivery. */
async function deliverDue(env: Bindings, incident?: string): Promise<void> {
  const now = Date.now();

  const due = env.DB.prepare(
    `UPDATE alert_deliveries SET attempts = attempts + 1, next_at = ?1
     WHERE (incident, provider) IN (
       SELECT incident, provider FROM alert_deliveries WHERE next_at <= ?2 AND attempts < ?3
         ${incident === undefined ? "" : "AND incident = ?4"}
       ORDER BY next_at LIMIT 6
     ) RETURNING incident, provider, message, attempts`,
  );

  const { results } = await due
    .bind(now + RETRY_MS, now, MAX_ATTEMPTS, ...(incident === undefined ? [] : [incident]))
    .all<Delivery>();

  const deliveries = await Promise.allSettled(
    results.map(async (row) => {
      const notifier = NOTIFIERS[row.provider];
      const target = await notifier.target(env);
      const { result, messageId } = target ? await notifier.send(target, row.message) : { result: "rejected" };
      if (result === "retry" && row.attempts < MAX_ATTEMPTS) return;

      if (target && result !== "sent") console.error(`Alert delivery failed (${row.provider})`);

      await env.DB.prepare(
        "UPDATE alert_deliveries SET next_at = NULL, message_id = ? WHERE incident = ? AND provider = ? AND attempts = ?",
      )
        .bind(messageId ?? null, row.incident, row.provider, row.attempts)
        .run();
    }),
  );

  if (deliveries.some((result) => result.status === "rejected")) console.error("Could not process an alert delivery");
}

/** Like `deliverDue`, for retractions: claims due ones with a stored message ID and deletes those messages. */
async function retractDue(env: Bindings, incident?: string): Promise<void> {
  const now = Date.now();

  const due = env.DB.prepare(
    `UPDATE alert_deliveries SET retract_attempts = retract_attempts + 1, retract_next_at = ?1
     WHERE (incident, provider) IN (
       SELECT incident, provider FROM alert_deliveries
       WHERE retract_next_at <= ?2 AND retract_attempts < ?3 AND message_id IS NOT NULL
         ${incident === undefined ? "" : "AND incident = ?4"}
       ORDER BY retract_next_at LIMIT 6
     ) RETURNING incident, provider, message_id, retract_attempts`,
  );

  const { results } = await due
    .bind(now + RETRY_MS, now, MAX_ATTEMPTS, ...(incident === undefined ? [] : [incident]))
    .all<Retraction>();

  const retractions = await Promise.allSettled(
    results.map(async (row) => {
      const notifier: Notifier = NOTIFIERS[row.provider];
      const target = await notifier.target(env);
      const result = target && notifier.retract ? await notifier.retract(target, row.message_id) : "rejected";
      if (result === "retry" && row.retract_attempts < MAX_ATTEMPTS) return;

      // The provider only: never the message ID next to the target, which holds the token.
      if (result !== "retracted") console.error(`Alert retraction failed (${row.provider})`);

      await env.DB.prepare(
        `UPDATE alert_deliveries SET retract_next_at = NULL,
           message_id = CASE WHEN ?4 THEN NULL ELSE message_id END
         WHERE incident = ?1 AND provider = ?2 AND retract_attempts = ?3`,
      )
        .bind(row.incident, row.provider, row.retract_attempts, result === "retracted" ? 1 : 0)
        .run();
    }),
  );

  if (retractions.some((result) => result.status === "rejected"))
    console.error("Could not process an alert retraction");
}
