import { describe, expect, it } from "vitest";
import { speak } from ".";
import { en } from "./en";
import { sk } from "./sk";

describe("Worker notices", () => {
  const delayed = {
    code: "day.not_created_yet",
    params: { cause: { code: "hetzner.error", params: { detail: "no capacity" } } },
  };

  it("renders nested notices in each language and keeps upstream details as they are", () => {
    expect(speak(delayed, en)).toBe("Server not created yet: Hetzner: no capacity");
    expect(speak(delayed, sk)).toBe("Server zatiaľ nie je vytvorený: Hetzner: no capacity");
  });

  it("names secrets and steps by their labels instead of their ids", () => {
    const missing = { code: "config.missing", params: { names: "…", secrets: "hetzner.api_token,media.password" } };
    expect(speak(missing, en)).toBe("Set in Settings first: Hetzner API token, media server password.");
    expect(speak({ code: "auto.step", params: { step: "play", text: "ok" } }, en)).toBe("Start the video: ok");
  });

  it("leaves a code it does not know to the Worker's English text", () => {
    expect(speak({ code: "new.code" })).toBeNull();
    expect(speak({ code: "day.not_created_yet", params: { cause: { code: "new.code" } } })).toBeNull();
    expect(speak(null)).toBeNull();
  });
});
