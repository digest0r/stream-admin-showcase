import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Bindings } from "../src/env";
import { destinationsFor } from "../src/stream-keys/destinations";
import { markUsed, purgeDate } from "../src/stream-keys/lifecycle";
import { getById, insertKey, updateKey } from "../src/stream-keys/store";

const DATE = "2026-11-20";
const bindings = env as Bindings;
const ALPHA_KEY = "AL-1234567890abcdefgh";
const status = async (id: string) => (await getById(env.DB, id))?.status;

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM stream_keys").run();
});

describe("stream key store", () => {
  it("hands out one destination per active or used key, never a disabled one", async () => {
    const active = await add("A");
    const used = await add("B");
    const disabled = await add("C");
    await markUsed(env.DB, DATE, [used]);
    await updateKey(bindings, disabled, { status: "disabled" }, "test");
    await add("other day", "2026-11-21");

    const { destinations, unreadable } = await destinationsFor(bindings, DATE);
    expect(destinations.map((destination) => destination.keyId)).toEqual([active, used]);

    expect(destinations[0]).toMatchObject({
      dst: `rtmps://ingest.alpha.example:443/live/${ALPHA_KEY}-A`,
      label: "alpha A",
    });

    expect(unreadable).toEqual([]);
  });

  it("reports a key without ciphertext or without a known network as unreadable", async () => {
    const lost = await add("A");
    await env.DB.prepare("UPDATE stream_keys SET key_ciphertext = NULL WHERE id = ?").bind(lost).run();
    const { destinations, unreadable } = await destinationsFor(bindings, DATE);
    expect(destinations).toEqual([]);
    expect(unreadable).toEqual([{ network: "alpha", account: "A" }]);
  });

  it("marks only the given active keys of the date used, and used keys can no longer be edited", async () => {
    const taken = await add("A");
    const left = await add("B");
    const disabled = await add("C");
    await updateKey(bindings, disabled, { status: "disabled" }, "test");

    expect(await markUsed(env.DB, DATE, [taken, disabled])).toBe(1);
    expect([await status(taken), await status(left), await status(disabled)]).toEqual(["used", "active", "disabled"]);
    expect(await updateKey(bindings, taken, { account: "X" }, "test")).toEqual({ ok: false, reason: "locked" });
    expect(await markUsed(env.DB, DATE, [])).toBe(0);
  });

  it("purges every key of the date, disabled ones included, and clears the ciphertext", async () => {
    const used = await add("A");
    await markUsed(env.DB, DATE, [used]);
    const disabled = await add("B");
    await updateKey(bindings, disabled, { status: "disabled" }, "test");
    await add("C");
    const tomorrow = await add("D", "2026-11-21");

    expect(await purgeDate(env.DB, DATE)).toBe(3);

    const { results } = await env.DB.prepare("SELECT status, key_ciphertext, key_iv FROM stream_keys WHERE date = ?")
      .bind(DATE)
      .all();

    expect(results).toEqual(Array(3).fill({ status: "purged", key_ciphertext: null, key_iv: null }));
    expect(await status(tomorrow)).toBe("active");
    expect(await purgeDate(env.DB, DATE)).toBe(0);
  });
});

async function add(account: string, date = DATE) {
  const result = await insertKey(
    bindings,
    { date, network: "alpha", key: `${ALPHA_KEY}-${account}`, eventUrl: "", account },
    { source: "admin" },
  );

  if (!result.ok) throw new Error(result.reason);

  return result.row.id;
}
