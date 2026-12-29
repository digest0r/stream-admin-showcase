/**
 * The notifier port: one alert channel each. A channel knows its secret, where it sends to once configured, how to
 * post one text and, where the channel allows it, how to delete a sent one. The alerts module decides what to send,
 * when, and retries.
 */
import { getSecret, readConfig, type SecretName, type SettingKey } from "../config";
import type { Bindings } from "../env";

export type SendResult = "sent" | "retry" | "rejected";

/** A send's result; `messageId` is the channel's ID of the posted message, when it has one. */
export type Sent = { result: SendResult; messageId?: string };

export type RetractResult = "retracted" | "retry" | "rejected";

export type Notifier = {
  readonly secret: SecretName;
  /** A setting the channel needs besides its secret. */
  readonly setting?: SettingKey;
  /** Where to send, or null while the channel is not configured. Contains credentials: never log it. */
  target(env: Bindings): Promise<string | null>;
  send(target: string, text: string): Promise<Sent>;
  /** Deletes a sent message; one that is already gone counts as retracted. Absent where the channel cannot delete. */
  retract?(target: string, messageId: string): Promise<RetractResult>;
};

export type Provider = keyof typeof NOTIFIERS;

type Reply = { status: number; json: unknown };

/** Posts `{ text }` to an incoming-webhook URL stored as the secret. Incoming webhooks cannot delete. */
const webhook = (secret: SecretName): Notifier => ({
  secret,
  target: (env) => getSecret(env, secret),
  async send(url, text) {
    const reply = await call(url, { text });
    return { result: reply && isOk(reply) ? "sent" : failed(reply) };
  },
});

const telegram: Notifier = {
  secret: "alerts.telegram_token",
  setting: "alerts.telegram_chat_id",
  async target(env) {
    const token = await getSecret(env, "alerts.telegram_token");
    const { telegramChatId } = (await readConfig(env.DB)).alerts;
    return token && telegramChatId ? JSON.stringify({ token, chatId: telegramChatId }) : null;
  },
  async send(target, text) {
    const { token, chatId } = JSON.parse(target) as { token: string; chatId: string };
    const reply = await call(`https://api.telegram.org/bot${token}/sendMessage`, { chat_id: chatId, text });
    if (!reply || !isOk(reply)) return { result: failed(reply) };

    const body = reply.json as { ok?: boolean; result?: { message_id?: unknown } } | null;
    if (body?.ok !== true) return { result: "rejected" };

    const id = body.result?.message_id;

    // Telegram message IDs are unique only within the chat that received the alert.
    return typeof id === "number" ? { result: "sent", messageId: `${chatId}:${id}` } : { result: "sent" };
  },
  async retract(target, messageId) {
    // Without the original chat in the stored ID, guessing from current settings could delete an unrelated message.
    const stored = /^(-?\d+):(\d+)$/.exec(messageId);

    if (!stored) return "rejected";

    const { token } = JSON.parse(target) as { token: string };

    const reply = await call(`https://api.telegram.org/bot${token}/deleteMessage`, {
      chat_id: stored[1],
      message_id: Number(stored[2]),
    });

    const body = reply?.json as { ok?: boolean; description?: unknown } | null;
    if (reply && isOk(reply) && body?.ok === true) return "retracted";

    // Telegram answers 400 rather than 404 for a message that no longer exists.
    if (reply?.status === 400 && /message to delete not found/i.test(String(body?.description))) return "retracted";

    return failed(reply);
  },
};

export const NOTIFIERS = {
  telegram,
  slack: webhook("alerts.slack_webhook"),
} satisfies Record<string, Notifier>;

export const PROVIDERS = Object.keys(NOTIFIERS) as Provider[];

/** The channels that can delete a sent message. */
export const RETRACTABLE = PROVIDERS.filter((provider) => (NOTIFIERS[provider] as Notifier).retract);

const isOk = (reply: Reply) => reply.status >= 200 && reply.status < 300;

/** A 429 or 5xx or a transport error (no reply) is worth a retry; anything else is final. */
const failed = (reply: Reply | null) =>
  !reply || reply.status === 429 || reply.status >= 500 ? ("retry" as const) : ("rejected" as const);

/** One API call with a JSON body. Null on a transport error or a timeout. */
async function call(url: string, body: unknown): Promise<Reply | null> {
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(4_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    return { status: response.status, json: parseJson(await response.text()) };
  } catch {
    // Transport errors can include the credential-bearing URL. Never log the exception or provider response.
    return null;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
