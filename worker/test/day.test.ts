import { describe, expect, it } from "vitest";
import {
  buildSchedule,
  DEFAULT_RUNDOWN,
  decideDay,
  extractDriveId,
  rundownProblem,
  zonedEpoch,
  zonedParts,
} from "../src/events/day";

describe("decideDay", () => {
  it("is a stream day when the date's row has a video link", () => {
    expect(decideDay([row("2026-11-19"), row("2026-11-20")], "2026-11-20", "20:00")).toEqual({
      kind: "stream",
      startTime: "20:00",
      videoName: "Video",
      playlistUrl: "PLAYLIST_URL",
      failoverUrl: "FAILOVER_URL",
    });
  });

  it("lets a time in the date cell override the configured start time", () => {
    expect(decideDay([row("2026-11-20 18:00")], "2026-11-20", "20:00")).toMatchObject({ startTime: "18:00" });
    expect(decideDay([row("2026-11-20")], "2026-11-20", "15:30")).toMatchObject({ startTime: "15:30" });
  });

  it("does not guess at a date cell it cannot read", () => {
    for (const cell of ["20.11.", "2026-11-20 24:00", "2026-11-200", "Date"])
      expect(decideDay([row(cell)], "2026-11-20", "20:00").kind).toBe("no-stream");
  });

  it("is a no-stream day without a row or without a video link", () => {
    expect(decideDay([row("2026-11-19")], "2026-11-20", "20:00")).toMatchObject({ reason: { code: "day.no_row" } });

    expect(decideDay([row("2026-11-20", "")], "2026-11-20", "20:00")).toMatchObject({
      reason: { code: "day.no_playlist" },
    });
  });
});

describe("drive ids", () => {
  it("reads file, open?id and bare ids", () => {
    expect(extractDriveId("https://drive.google.com/file/d/abcDEF_1234567/view?usp=sharing")).toBe("abcDEF_1234567");
    expect(extractDriveId("https://drive.google.com/open?id=abcDEF_1234567")).toBe("abcDEF_1234567");
    expect(extractDriveId(" abcDEF_1234567 ")).toBe("abcDEF_1234567");
    expect(() => extractDriveId("not a link!")).toThrow();
  });
});

describe("time zones", () => {
  it("converts local wall-clock time, winter and summer", () => {
    expect(new Date(zonedEpoch("2026-11-20", "20:00", "Europe/Bratislava")).toISOString()).toBe(
      "2026-11-20T19:00:00.000Z",
    );

    expect(new Date(zonedEpoch("2026-07-20", "20:00", "Europe/Bratislava")).toISOString()).toBe(
      "2026-07-20T18:00:00.000Z",
    );
  });

  it("reads the local date", () => {
    expect(zonedParts(Date.parse("2026-11-20T23:30:00Z"), "Europe/Bratislava").date).toBe("2026-11-21");
  });
});

describe("schedule", () => {
  it("follows the default rundown and adds the shutdown sequence only once the end is known", () => {
    const start = Date.parse("2026-11-20T19:00:00Z");

    const before = buildSchedule({
      startEpoch: start,
      rundown: DEFAULT_RUNDOWN,
      playAttempts: 0,
      finishedAtEpoch: null,
    });

    expect(before.map((step) => [step.id, (step.at - start) / 1000])).toEqual([
      ["init", -600],
      ["refresh-1", -300],
      ["refresh-2", -60],
      ["enable", -15],
      ["play", 13],
      ["disable-failover", 20],
    ]);

    const after = buildSchedule({
      startEpoch: start,
      rundown: DEFAULT_RUNDOWN,
      playAttempts: 2,
      finishedAtEpoch: start + 3_600_000,
    });

    expect(after.find((step) => step.id === "play")!.at).toBe(start + 13_000 + 50_000);

    expect(after.map((step) => step.id).slice(-5)).toEqual([
      "disable-all",
      "remove-restream",
      "purge-keys",
      "archive",
      "teardown",
    ]);
  });
});

describe("rundown", () => {
  it("places each step at its configured offset", () => {
    const start = Date.parse("2026-11-20T14:30:00Z");
    const rundown = { init: -1200, "refresh-1": -600, "refresh-2": -120, enable: -30, play: 5, "disable-failover": 60 };
    const steps = buildSchedule({ startEpoch: start, rundown, playAttempts: 1, finishedAtEpoch: null });

    expect(steps.map((step) => [step.id, (step.at - start) / 1000])).toEqual([
      ["init", -1200],
      ["refresh-1", -600],
      ["refresh-2", -120],
      ["enable", -30],
      ["play", 30],
      ["disable-failover", 60],
    ]);
  });

  it("accepts only whole, increasing offsets for every step", () => {
    expect(rundownProblem(DEFAULT_RUNDOWN)).toBeNull();
    expect(rundownProblem({ ...DEFAULT_RUNDOWN, enable: -400 })).toMatch(/later/);
    expect(rundownProblem({ ...DEFAULT_RUNDOWN, play: 1.5 })).not.toBeNull();
    expect(rundownProblem({ ...DEFAULT_RUNDOWN, init: -20_000 })).not.toBeNull();
    expect(rundownProblem({ ...DEFAULT_RUNDOWN, extra: 1 })).not.toBeNull();
    const { play: _play, ...missing } = DEFAULT_RUNDOWN;
    expect(rundownProblem(missing)).not.toBeNull();
    expect(rundownProblem([1, 2])).not.toBeNull();
  });
});

const row = (date: string, videoLink = "PLAYLIST_URL"): string[] => [date, "Video", videoLink, "FAILOVER_URL"];
