import { describe, expect, it } from "vitest";
import { canSkip, type EventView, phaseOf } from "../src/events/stream-event";
import { todayRows } from "../src/views/today";

describe("today view", () => {
  it("names the phase of the day's event", () => {
    expect(phaseOf(null)).toBe("undecided");
    expect(phaseOf(event())).toBe("planned");
    expect(phaseOf(event({ status: "RUNNING" }))).toBe("planned");
    expect(phaseOf(event({ status: "RUNNING", playVerified: true }))).toBe("live");

    expect(phaseOf(event({ status: "RUNNING", playVerified: true, finishedAt: "2026-11-20T20:00:00Z" }))).toBe(
      "planned",
    );

    expect(phaseOf(event({ status: "DONE" }))).toBe("ended");

    for (const status of ["NO_STREAM", "FAILED", "SKIPPED"] as const)
      expect(phaseOf(event({ status }))).toBe("stopped");
  });

  it("allows skipping only until a server is ordered", () => {
    expect(canSkip(null)).toBe(true);
    expect(canSkip(event())).toBe(true);
    expect(canSkip(event({ runId: "r1" }))).toBe(false);
    expect(canSkip(event({ status: "RUNNING" }))).toBe(false);
  });

  it("orders the rows: decision, rundown, end of the video, clean-up", () => {
    const rows = todayRows(
      plan([
        { id: "init", at: "2026-11-20T18:50:00.000Z", done: true },
        { id: "play", at: "2026-11-20T19:00:13.000Z", done: false, attempt: 2 },
      ]),
      event(),
    );

    expect(rows.map((row) => row.key)).toEqual([
      "decide",
      "init",
      "play",
      "end",
      "disable-all",
      "remove-restream",
      "purge-keys",
      "archive",
      "teardown",
    ]);

    expect(rows[0]).toEqual({ key: "decide", at: "2026-11-20T16:30:00.000Z", done: true });
    expect(rows[2]).toMatchObject({ attempt: 2, done: false });
    expect(rows[3]).toEqual({ key: "end", at: null, done: false });
    expect(rows.at(-1)).toEqual({ key: "teardown", at: null, done: false });
  });
});

const event = (over: Partial<EventView> = {}): EventView => ({
  date: "2026-11-20",
  status: "PLANNED",
  reason: null,
  reasonNotice: null,
  startTime: "20:00",
  videoName: "Video",
  runId: null,
  playVerified: false,
  finishedAt: null,
  ...over,
});

const plan = (steps: { id: string; at: string; done: boolean; attempt?: number }[]) =>
  ({
    date: "2026-11-20",
    timeZone: "Europe/Bratislava",
    decisionAt: "2026-11-20T16:30:00.000Z",
    startAt: "2026-11-20T19:00:00.000Z",
    playAttempts: 0,
    steps,
  }) as Parameters<typeof todayRows>[0];
