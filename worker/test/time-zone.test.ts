import { describe, expect, it } from "vitest";
import { timeZone } from "../src/config/setting-schema";
import { zonedParts } from "../src/events/day";
import { DEFAULT_TIME_ZONE, zoneFormatter } from "../src/time-zone";

describe("time zone formatters", () => {
  it("reuses one formatter per zone", () => {
    expect(zoneFormatter(DEFAULT_TIME_ZONE)).toBe(zoneFormatter(DEFAULT_TIME_ZONE));
    expect(zoneFormatter("America/New_York")).toBe(zoneFormatter("America/New_York"));
  });

  it("keeps zones apart", () => {
    const noon = Date.UTC(2026, 11, 26, 12);

    expect(zonedParts(noon, DEFAULT_TIME_ZONE).hour).toBe(13);
    expect(zonedParts(noon, "America/New_York").hour).toBe(7);
  });

  it("still rejects an unknown zone, also the second time", () => {
    expect(timeZone("Mars/Olympus")).not.toBeNull();
    expect(timeZone("Mars/Olympus")).not.toBeNull();
    expect(timeZone("America/New_York")).toBeNull();
  });
});
