import { describe, expect, it } from "vitest";
import { adjacentMonth } from "../schedule/format";
import { calendarDate, clock, longDate, monthLabel, shortDate, weekday } from "./format";

describe("stream calendar", () => {
  it("keeps the stream date across calendar and year boundaries", () => {
    expect(calendarDate("2028-02-29").toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(adjacentMonth("2026-12", 1)).toBe("2027-01");
    expect(adjacentMonth("2027-01", -1)).toBe("2026-12");
    expect(shortDate("2027-01-01")).toBe("01/01");
    expect(longDate("2027-01-01")).toContain("Friday");
    expect(weekday("2027-01-01")).toBe("Fri");
    expect(monthLabel("2027-01")).toContain("2027");
  });

  it("converts timestamps in the stream time zone across a daylight saving transition", () => {
    expect(clock("2026-03-29T00:59:59Z", "Europe/Bratislava", true)).toBe("01:59:59");
    expect(clock("2026-03-29T01:00:00Z", "Europe/Bratislava")).toBe("03:00");
  });
});
