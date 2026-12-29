import { describe, expect, it } from "vitest";
import { validateSubmission } from "../src/stream-keys/rules";
import fixtures from "./fixtures/stream-key-rules.json";

// The rules as data: a form in another repository can run the same file, so the two cannot drift apart unnoticed.
describe("shared stream-key rule fixtures", () => {
  for (const testCase of fixtures.cases) {
    it(testCase.name, () => {
      const result = validateSubmission(testCase.input, new Date(fixtures.now));

      if (testCase.expect.ok) expect(result).toEqual({ ok: true, data: testCase.expect.data });
      else expect(result).toEqual({ ok: false, errors: testCase.expect.errors });
    });
  }
});
