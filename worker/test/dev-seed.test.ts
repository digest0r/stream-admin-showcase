import { env } from "cloudflare:test";
import { expect, it } from "vitest";
import { seedDemo } from "../dev/demo";
import { readHistory } from "../src/history";
import { validateKey } from "../src/stream-keys/rules";
import { decryptKey } from "../src/stream-keys/secret";
import { listKeys, updateKey } from "../src/stream-keys/store";
import { assignVideo, createVideo, scheduledVideo } from "../src/videos";
import { setSetting } from "./settings-helper";

const now = Date.parse("2026-12-31T16:30:00Z");
const today = "2027-01-01";

it("seeds editable keys, upcoming dates and completed history in the stream time zone", async () => {
  await setSetting("stream.timezone", "Asia/Tokyo");

  expect(await seedDemo(env, now)).toMatchObject({
    today,
    keysAdded: 7,
    videosAdded: 4,
    scheduled: 5,
    historyAdded: 2,
  });

  const keys = await listKeys(env.DB, { date: today });
  expect(keys.map((key) => key.status)).toEqual(["active", "active", "active", "disabled"]);

  for (const key of keys) {
    const value = await decryptKey(env, key.id);
    expect(validateKey(key.network, value ?? "").ok).toBe(true);
  }

  expect(await listKeys(env.DB, { date: "2027-01-02" })).toHaveLength(2);
  const history = await readHistory(env.DB, "2026-12");
  expect(history.runs.map((run) => run.state)).toEqual(["DONE", "DONE"]);
  expect(history.days.map((day) => day.status)).toEqual(["DONE", "DONE"]);
});

it("keeps local edits and existing slots across reruns and midnight", async () => {
  await setSetting("stream.timezone", "Asia/Tokyo");

  const video = await createVideo(env.DB, {
    name: "Original",
    videoLink: null,
    failoverLink: null,
    durationSeconds: 120,
  });

  await assignVideo(env.DB, today, video.id);
  await seedDemo(env, now);
  const [first] = await listKeys(env.DB, { date: today });
  await updateKey(env, first!.id, { account: "Edited" }, "admin");

  expect(await seedDemo(env, now)).toMatchObject({ keysAdded: 0, videosAdded: 0, scheduled: 0, historyAdded: 0 });
  expect(await seedDemo(env, now + 86_400_000)).toMatchObject({ keysAdded: 4, scheduled: 1, historyAdded: 0 });
  expect((await scheduledVideo(env.DB, today))?.id).toBe(video.id);
  expect((await listKeys(env.DB, { date: today }))[0]?.account).toBe("Edited");
  expect(await listKeys(env.DB, { date: "2027-01-02" })).toHaveLength(4);
});
