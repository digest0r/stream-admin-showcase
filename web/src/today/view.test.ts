import { expect, it } from "vitest";
import type { TodayView } from "../api";
import { headline, videoProgress } from "./view";

it("stops showing the live clock when cleanup starts even if the cached status is still playing", () => {
  const startAt = "2026-12-20T18:00:00Z";
  const now = Date.parse(startAt) + 60_000;
  const stream = { restream: true, playing: { fileId: "file", name: "Video" } };

  const view = {
    phase: "live",
    today: { startAt, timeZone: "UTC" },
    event: { runId: "run", status: "RUNNING", videoName: "Video" },
    active: { id: "run" },
    rows: [{ key: "play", at: startAt, done: true }],
    videoSeconds: 120,
  } as TodayView;

  expect(videoProgress(view, stream, now)).toMatchObject({ elapsed: 60_000, left: 60_000 });

  view.phase = "planned";
  const day = { ...view.event!, finishedAt: new Date(now).toISOString() };
  expect(videoProgress(view, stream, now)).toBeNull();
  expect(headline(view, day, now).target).toBeUndefined();
});
