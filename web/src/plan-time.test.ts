import { describe, expect, it } from "vitest";
import { clockSeconds, offsetFromStart, wallClock } from "./plan-time";

describe("rundown clock controls", () => {
  it("preserves second-precision offsets on either side of the start", () => {
    const start = clockSeconds("20:00")!;
    expect(offsetFromStart(clockSeconds("19:59:45")!, start)).toBe(-15);
    expect(offsetFromStart(clockSeconds("20:00:13")!, start)).toBe(13);
    expect(offsetFromStart(clockSeconds("20:00")!, start)).toBe(0);
    expect(clockSeconds("")).toBeNull();
  });

  it("round-trips steps on the previous and following day around midnight", () => {
    for (const [start, offset, expected] of [
      [clockSeconds("00:05")!, -600, "23:55:00"],
      [clockSeconds("23:55")!, 600, "00:05:00"],
    ] as const) {
      expect(wallClock(start + offset)).toBe(expected);
      expect(offsetFromStart(clockSeconds(expected)!, start)).toBe(offset);
    }
  });
});
