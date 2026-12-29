import { describe, expect, it } from "vitest";
import type { StreamKey, StreamStatus } from "../api";
import { destinations } from "./key-sync";

const key = (id: string, status: StreamKey["status"]): StreamKey => ({
  id,
  date: "2026-12-09",
  network: "alpha",
  keyHint: "…abcd",
  eventUrl: "",
  account: id,
  source: "form",
  status,
  createdAt: "",
  updatedAt: "",
  updatedBy: null,
});

const keys = [key("a", "used"), key("b", "active"), key("c", "disabled"), key("d", "purged")];

describe("destinations", () => {
  it("waits for a server before any key can be missing", () => {
    const result = destinations(keys, null);
    expect(result.rows.map((row) => row.sync)).toEqual(["noServer", "noServer", "notGoing", "purged"]);
    expect(result).toMatchObject({ expected: 2, missing: 0, purged: 1 });
  });

  it("matches outputs to keys and lists outputs without one", () => {
    const stream: StreamStatus = {
      restream: true,
      outputs: [
        { id: "o1", label: "alpha a", enabled: true, keyId: "a" },
        { id: "o2", label: "alpha old", enabled: false, keyId: null },
      ],
    };

    const result = destinations(keys, stream);

    expect(result.rows.map((row) => [row.key.id, row.sync, row.live])).toEqual([
      ["a", "onServer", true],
      ["b", "missing", false],
      ["c", "notGoing", false],
      ["d", "purged", false],
    ]);

    expect(result.stray.map((output) => output.id)).toEqual(["o2"]);
    expect(result).toMatchObject({ live: 1, expected: 2, missing: 1 });
  });

  it("counts only live keys, even when a stray or duplicate output is enabled", () => {
    const result = destinations(keys, {
      restream: true,
      outputs: [
        { id: "o1", label: "alpha a", enabled: true, keyId: "a" },
        { id: "o2", label: "alpha old", enabled: true, keyId: null },
        { id: "o3", label: "alpha a", enabled: false, keyId: "a" },
      ],
    });

    expect(result).toMatchObject({ live: 1, expected: 2, missing: 1, purged: 1 });
    expect(result.rows[0]?.live).toBe(true);
  });
});
