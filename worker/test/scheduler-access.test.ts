import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { zonedParts } from "../src/events/day";
import { addUser, login, request, useAuthFixture } from "./auth-fixture";

useAuthFixture();

describe("scheduler authorization", () => {
  it("denies admin APIs and all key mutations", async () => {
    await addUser("viewer@example.com", "scheduler");
    const cookie = await login("viewer@example.com");
    expect((await request("viewer@example.com", "/api/settings", {}, cookie)).status).toBe(403);

    expect(
      (await request("viewer@example.com", "/api/automation/check-today", { method: "POST" }, cookie)).status,
    ).toBe(403);

    expect(
      (await request("viewer@example.com", "/api/stream-keys", { method: "POST", body: JSON.stringify({}) }, cookie))
        .status,
    ).toBe(403);
  });

  it("can only list reduced key records for today in the configured timezone", async () => {
    await addUser("viewer@example.com", "scheduler");
    const cookie = await login("viewer@example.com");
    const today = zonedParts(Date.now(), "Europe/Bratislava").date;
    const createdAt = "2026-11-30T12:15:00.000Z";

    await env.DB.prepare(
      `INSERT INTO stream_keys
       (id, date, network, key_hmac, key_hint, event_url, account, source, updated_by, created_at)
       VALUES ('today', ?, 'alpha', 'one', '…1234', 'https://example.com/event', 'Account', 'admin', 'admin@example.com', ?),
              ('future', '2099-01-01', 'beta', 'two', '…5678', '', 'Future', 'admin', 'admin@example.com', ?)`,
    )
      .bind(today, createdAt, createdAt)
      .run();

    const response = await request("viewer@example.com", "/api/stream-keys?from=2000-01-01", {}, cookie);
    expect(response.status).toBe(200);
    const body = await response.json<{ timeZone: string; keys: Record<string, unknown>[] }>();
    expect(body.timeZone).toBe("Europe/Bratislava");

    expect(body.keys).toEqual([
      {
        id: "today",
        date: today,
        network: "alpha",
        keyHint: "…1234",
        eventUrl: "https://example.com/event",
        account: "Account",
        status: "active",
        createdAt,
      },
    ]);

    expect(JSON.stringify(body)).not.toContain("updatedBy");
    expect(JSON.stringify(body)).not.toContain("source");

    const otherDay = await request("viewer@example.com", "/api/stream-keys?date=2099-01-01", {}, cookie);
    expect((await otherDay.json<{ keys: unknown[] }>()).keys).toEqual([]);
  });

  it("receives history summaries without run, cost, reason, or log data", async () => {
    await addUser("viewer@example.com", "scheduler");
    const cookie = await login("viewer@example.com");

    await env.DB.prepare(
      `INSERT INTO stream_events (date, status, video_name, start_time, reason, run_id)
       VALUES ('2026-11-30', 'DONE', 'Daily video', '20:00', 'private detail', 'run-secret')`,
    ).run();

    const response = await request("viewer@example.com", "/api/history-summary", {}, cookie);
    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      timeZone: "Europe/Bratislava",
      days: [{ date: "2026-11-30", status: "DONE", videoName: "Daily video", startTime: "20:00" }],
    });

    expect((await request("viewer@example.com", "/api/history", {}, cookie)).status).toBe(403);
  });

  it("can prepare an empty calendar, book a placeholder, and complete its details later", async () => {
    const email = "scheduler@example.com";
    await addUser(email, "scheduler");
    const cookie = await login(email);
    const schedulePath = "/api/schedule?month=2028-02";
    const dayPath = "/api/schedule/2028-02-29";

    const call = (path: string, method = "GET", data?: object) =>
      request(email, path, { method, body: data && JSON.stringify(data) }, cookie);

    expect((await request(email, schedulePath)).status).toBe(401);

    const empty = await (await call(schedulePath)).json<{
      source: string;
      days: { date: string; videoId: string | null }[];
    }>();

    expect(empty.source).toBe("database");
    expect(empty.days).toHaveLength(29);
    expect(empty.days[28]).toMatchObject({ date: "2028-02-29", videoId: null });
    expect((await call("/api/schedule/2028-02-30", "PUT", { videoId: null })).status).toBe(422);
    expect((await call(dayPath, "PUT", { videoId: "unknown" })).status).toBe(422);

    const created = await call("/api/videos", "POST", { name: " Coming soon " });
    expect(created.status).toBe(201);
    const { video } = await created.json<{ video: { id: string } }>();

    expect(video).toMatchObject({
      name: "Coming soon",
      durationSeconds: null,
      videoLink: null,
      failoverLink: null,
      note: null,
    });

    expect((await call(dayPath, "PUT", { videoId: video.id })).status).toBe(204);

    expect(
      (await call(`/api/videos/${video.id}`, "PUT", { name: "Coming soon", videoLink: "javascript:alert(1)" })).status,
    ).toBe(422);

    const videoPath = `/api/videos/${video.id}`;

    const details = {
      name: "Coming soon",
      durationSeconds: 60,
      videoLink: "PLAYLISTFILE1",
      failoverLink: "FAILOVERFILE1",
    };

    const note = "Intro: <draft>\nProducer's review pending.";
    expect((await call(videoPath, "PUT", { ...details, note: "x".repeat(501) })).status).toBe(422);
    expect((await call(videoPath, "PUT", { ...details, note: ` ${note} ` })).status).toBe(200);
    expect((await call(videoPath, "PUT", details)).status).toBe(200);

    expect(await (await call("/api/videos")).json()).toMatchObject({
      videos: [
        { id: video.id, durationSeconds: 60, videoLink: "https://drive.google.com/open?id=PLAYLISTFILE1", note },
      ],
    });

    expect(await (await call(videoPath, "PUT", { ...details, note: "" })).json()).toMatchObject({
      video: { note: null },
    });

    const scheduled = await (await call(schedulePath)).json<typeof empty>();
    expect(scheduled.days[28]).toMatchObject({ videoId: video.id });
    expect((await call(dayPath, "PUT", { videoId: null })).status).toBe(204);
    const cleared = await (await call(schedulePath)).json<typeof empty>();
    expect(cleared.days[28]?.videoId).toBeNull();
  });

  it("can hide and restore a video without removing existing schedule assignments", async () => {
    const email = "scheduler@example.com";
    await addUser(email, "scheduler");
    const cookie = await login(email);

    const call = (path: string, method: string, data?: object) =>
      request(email, path, { method, body: data && JSON.stringify(data) }, cookie);

    const { video } = await (await call("/api/videos", "POST", { name: "Old video" })).json<{
      video: { id: string; hidden: boolean };
    }>();

    expect(video.hidden).toBe(false);
    const path = `/api/videos/${video.id}`;
    const booking = { videoId: video.id };
    expect((await call("/api/schedule/2028-02-01", "PUT", booking)).status).toBe(204);
    expect((await call(path, "PATCH", { hidden: "true" })).status).toBe(422);
    expect(await (await call(path, "PATCH", { hidden: true })).json()).toMatchObject({ video: { hidden: true } });
    expect((await call("/api/schedule/2028-02-02", "PUT", booking)).status).toBe(422);
    expect(await (await call(path, "PUT", { name: "Retitled" })).json()).toMatchObject({ video: { hidden: true } });
    const schedule = await (await call("/api/schedule?month=2028-02", "GET")).json();

    expect(schedule).toMatchObject({
      startTime: "20:00",
      days: expect.arrayContaining([expect.objectContaining(booking)]),
    });

    expect(await (await call(path, "PATCH", { hidden: false })).json()).toMatchObject({ video: { hidden: false } });
    expect((await call("/api/schedule/2028-02-02", "PUT", booking)).status).toBe(204);
  });
});
