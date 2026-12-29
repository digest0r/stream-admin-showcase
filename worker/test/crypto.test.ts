import { describe, expect, it } from "vitest";
import { decryptSecret, encryptionKey, encryptSecret } from "../src/crypto";

const KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
const OTHER_KEY = "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";

describe("secret encryption", () => {
  it("round-trips", async () => {
    const { ciphertext, iv } = await encryptSecret("hunter2-hunter2", KEY, "media.password");
    expect(ciphertext).not.toContain("hunter2");
    expect(await decryptSecret(ciphertext, iv, KEY, "media.password")).toBe("hunter2-hunter2");
  });

  it("fails to decrypt with a different AAD", async () => {
    const { ciphertext, iv } = await encryptSecret("value-value", KEY, "hetzner.api_token");
    await expect(decryptSecret(ciphertext, iv, KEY, "media.password")).rejects.toThrow();
  });

  it("rejects a wrong-length key", async () => {
    await expect(encryptSecret("value-value", btoa("short"), "x")).rejects.toThrow();
  });

  it("rejects a non-base64 key", async () => {
    await expect(encryptSecret("value-value", "not base64 !!!", "x")).rejects.toThrow();
  });

  it("rejects a missing key", async () => {
    await expect(encryptSecret("value-value", undefined, "x")).rejects.toThrow();
  });

  it("reuses the imported key for the same master key only", async () => {
    expect(await encryptionKey(KEY)).toBe(await encryptionKey(KEY));
    const { ciphertext, iv } = await encryptSecret("value-value", KEY, "x");
    await encryptionKey(OTHER_KEY);
    await expect(decryptSecret(ciphertext, iv, OTHER_KEY, "x")).rejects.toThrow();
    expect(await decryptSecret(ciphertext, iv, KEY, "x")).toBe("value-value");
  });
});
