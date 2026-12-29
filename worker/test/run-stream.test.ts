import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Bindings } from "../src/env";
import { zonedParts } from "../src/events/day";
import { insertKey } from "../src/stream-keys/store";
import { media } from "./media-server-fake";
import { ALPHA_KEY, allSecrets, call, post, useRunsFixture } from "./runs-fixture";

useRunsFixture();

describe("manual stream control", () => {
  const readyRun = async () => {
    await allSecrets();
    await env.DB.prepare("INSERT INTO runs (id, date, state) VALUES ('r1', '2026-11-20', 'READY')").run();
  };

  it("is refused until the media server is ready", async () => {
    await allSecrets();
    await env.DB.prepare("INSERT INTO runs (id, date, state) VALUES ('r1', '2026-11-20', 'PROVISIONING')").run();
    expect((await post("/api/runs/r1/stream/setup")).status).toBe(409);
  });

  it("creates the restream and outputs from the day's keys without leaking them", async () => {
    await readyRun();

    const add = (date: string, key: string, account: string) =>
      insertKey(env as Bindings, { date, network: "alpha", key, eventUrl: "", account }, { source: "admin" });

    await add("2026-11-20", ALPHA_KEY, "Živý kanál, štúdio");
    await add("2026-11-21", "AL-otherdaykey000000", "Other day");

    const res = await post("/api/runs/r1/stream/setup", {});
    expect(res.status).toBe(200);
    const summary = await res.json<{ added: number; restreamId: string }>();
    expect(summary).toMatchObject({ added: 1, restreamId: media.restream?.id });
    expect(JSON.stringify(summary)).not.toContain(ALPHA_KEY);

    expect(media.restream?.outputs).toMatchObject([
      { url: `rtmps://ingest.alpha.example:443/live/${ALPHA_KEY}`, label: "alpha Živý kanál, štúdio" },
    ]);

    const events = JSON.stringify((await env.DB.prepare("SELECT message FROM run_events").all()).results);
    expect(events).not.toContain(ALPHA_KEY);
  });

  it("status returns output labels but never the destination URL", async () => {
    await readyRun();
    media.prepare();
    media.addOutput("o1", true, "alpha Test", `rtmps://x/${ALPHA_KEY}`);

    const text = await (await call("/api/runs/r1/stream")).text();
    expect(text).toContain("alpha Test");
    expect(text).not.toContain(ALPHA_KEY);
  });

  it("turns a media server failure into a 502 without echoing the upstream body", async () => {
    await readyRun();
    media.failNext = 1;
    const res = await call("/api/runs/r1/stream");
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("unavailable");
  });
});

describe("today API", () => {
  const today = () => zonedParts(Date.now(), "Europe/Bratislava").date;

  type View = {
    active: { id: string } | null;
    lastRun: { id: string } | null;
    events: { id: number; message: string }[];
    eventsMode: string;
    stream: unknown;
    today: { date: string };
  };

  const view = async (query = "") => (await call(`/api/today${query}`)).json<View>();

  async function runWithEvents(id: string, state: string, messages: string[]) {
    await env.DB.prepare("INSERT INTO runs (id, date, state) VALUES (?, ?, ?)").bind(id, today(), state).run();

    for (const message of messages)
      await env.DB.prepare("INSERT INTO run_events (run_id, level, message) VALUES (?, 'info', ?)")
        .bind(id, message)
        .run();
  }

  it("returns today's latest run with its events, then only the newer ones", async () => {
    await runWithEvents("r1", "DONE", ["one", "two"]);
    const first = await view();
    expect(first.lastRun?.id).toBe("r1");
    expect(first.active).toBeNull();
    expect(first.eventsMode).toBe("full");
    expect(first.events.map((event) => event.message)).toEqual(["one", "two"]);

    await env.DB.prepare("INSERT INTO run_events (run_id, level, message) VALUES ('r1', 'info', 'three')").run();
    const next = await view(`?run=r1&after=${first.events.at(-1)?.id}`);
    expect(next.eventsMode).toBe("after");
    expect(next.events.map((event) => event.message)).toEqual(["three"]);
  });

  it("sends the full log when the asked run is not the shown one", async () => {
    await runWithEvents("r1", "DONE", ["one"]);
    const body = await view("?run=other&after=999");
    expect(body.eventsMode).toBe("full");
    expect(body.events.map((event) => event.message)).toEqual(["one"]);
  });

  it("asks the media server for the stream status only when the client wants it", async () => {
    await allSecrets();
    await runWithEvents("r1", "READY", []);
    const quiet = await view();
    expect(quiet.active?.id).toBe("r1");
    expect(quiet.stream).toBeNull();
    expect(media.calls).toEqual([]);

    expect((await view("?stream=1")).stream).toEqual({ restream: false });
  });
});
