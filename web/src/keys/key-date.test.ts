import { describe, expect, it } from "vitest";
import { formatKeyDate, parseKeyDate } from "./key-date";

describe("manual key dates", () => {
  it("displays the day first and converts it back to the ISO day expected by the API", () => {
    expect(formatKeyDate("2026-12-01")).toBe("01/12/2026");
    expect(parseKeyDate("1/12/2026")).toBe("2026-12-01");
    expect(parseKeyDate("1. 12. 2026")).toBe("2026-12-01");
  });

  it("rejects dates that would roll into the next month", () => {
    expect(parseKeyDate("31.04.2026")).toBeNull();
    expect(parseKeyDate("29.02.2026")).toBeNull();
    expect(parseKeyDate("29.02.2028")).toBe("2028-02-29");
  });
});
