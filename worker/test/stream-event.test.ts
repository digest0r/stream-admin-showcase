import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import * as day from "../src/events/stream-event";
import { notice } from "../src/notices";

const DATE = "2026-11-20";
const db = env.DB;

const planned: day.Decision = {
  status: "PLANNED",
  startTime: "20:00",
  videoName: "Video",
  playlistFileId: "PLAYLISTFILE1",
  failoverFileId: "FAILOVERFILE1",
};

beforeEach(async () => {
  await db.prepare("DELETE FROM stream_events").run();
});

describe("stream day", () => {
  it("records a decision once and reads it back in camelCase", async () => {
    await day.recordDecision(db, DATE, planned);
    await day.recordDecision(db, DATE, { status: "NO_STREAM", reason: notice("day.no_row", { label: "17.11" }) });

    expect(await day.getEvent(db, DATE)).toMatchObject({
      status: "PLANNED",
      startTime: "20:00",
      playlistFileId: "PLAYLISTFILE1",
      doneSteps: [],
      playVerified: false,
    });
  });

  it("stores a reason as English text and as a notice the dashboard can translate", async () => {
    await day.recordDecision(db, DATE, planned);
    const cause = notice("hetzner.error", { detail: "no capacity" });
    await day.fail(db, DATE, notice("day.not_created_yet", { cause }));

    expect(await day.getEvent(db, DATE)).toMatchObject({
      status: "FAILED",
      reason: "Server not created yet: Hetzner: no capacity",
      reasonNotice: { code: "day.not_created_yet", params: { cause } },
    });
  });

  it("attaches one run per day", async () => {
    await day.recordDecision(db, DATE, planned);
    await day.attachRun(db, DATE, "r1");
    await day.attachRun(db, DATE, "r2");
    expect((await day.getEvent(db, DATE))?.runId).toBe("r1");
  });

  it("allows only the listed transitions", async () => {
    await day.recordDecision(db, DATE, { status: "NO_STREAM", reason: notice("day.no_row", { label: "17.11" }) });
    expect(await day.start(db, DATE)).toBe(false);
    expect(await day.fail(db, DATE, notice("day.late_decision"))).toBe(false);
    expect((await day.getEvent(db, DATE))?.status).toBe("NO_STREAM");

    await db.prepare("DELETE FROM stream_events").run();
    await day.recordDecision(db, DATE, planned);
    expect(await day.start(db, DATE)).toBe(true);
    expect(await day.start(db, DATE)).toBe(false);
    expect(await day.finish(db, DATE)).toBe(true);
    expect(await day.fail(db, DATE, notice("day.late_decision"))).toBe(false);
    expect((await day.getEvent(db, DATE))?.status).toBe("DONE");
  });

  it("skips a planned day without a run, or an undecided day, but not a day with a run", async () => {
    expect(await day.skipEvent(db, DATE)).toBe(true);
    expect((await day.getEvent(db, DATE))?.status).toBe("SKIPPED");

    await db.prepare("DELETE FROM stream_events").run();
    await day.recordDecision(db, DATE, planned);
    await day.attachRun(db, DATE, "r1");
    expect(await day.skipEvent(db, DATE)).toBe(false);
    expect((await day.getEvent(db, DATE))?.status).toBe("PLANNED");
  });

  it("marks steps done idempotently and keeps their order", async () => {
    await day.recordDecision(db, DATE, planned);
    await day.completeStep(db, DATE, "init");
    await day.completeStep(db, DATE, "refresh-1");
    await day.completeStep(db, DATE, "init");
    expect((await day.getEvent(db, DATE))?.doneSteps).toEqual(["init", "refresh-1"]);
  });

  it("holds the lock against a second tick and releases it afterwards", async () => {
    await day.recordDecision(db, DATE, planned);
    let inner: boolean | undefined;

    const outer = await day.withLock(db, DATE, 1_000, async () => {
      inner = await day.withLock(db, DATE, 2_000, async () => {});
    });

    expect([outer, inner]).toEqual([true, false]);
    expect(await day.withLock(db, DATE, 3_000, async () => {})).toBe(true);
  });

  it("lists days for the dashboard without internal fields", async () => {
    await day.recordDecision(db, DATE, planned);
    await day.recordPlayAttempt(db, DATE, 1, true);
    const [view] = await day.listRecentEvents(db);

    expect(view).toEqual({
      date: DATE,
      status: "PLANNED",
      reason: null,
      reasonNotice: null,
      startTime: "20:00",
      videoName: "Video",
      runId: null,
      playVerified: true,
      finishedAt: null,
    });
  });
});
