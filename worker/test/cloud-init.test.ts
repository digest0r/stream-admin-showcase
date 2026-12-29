import { describe, expect, it } from "vitest";
import { tunnelBootScript } from "../src/ingress/cloudflare-tunnel";
import { buildUserData } from "../src/provision/cloud-init";
import { mediaServerBackend } from "../src/restream/media-server";
import { MEDIA_PASSWORD } from "./media-server-fake";

describe("cloud-init", () => {
  const image = "registry.example.com/media-server:1.0.0";

  const bootScript = (overrides: { password?: string; image?: string } = {}) =>
    mediaServerBackend.bootScript({ password: MEDIA_PASSWORD, image, ...overrides });

  const userData = () =>
    buildUserData({ backendScript: bootScript(), ingressScript: tunnelBootScript("tok'en;rm -rf /") });

  it("pins the image, listens on localhost only, and starts the tunnel after the password is set", () => {
    const script = userData();
    expect(script).toContain(image);
    expect(script).toContain("-p 127.0.0.1:80:8080");
    expect(script.indexOf("cloudflared service install")).toBeGreaterThan(script.indexOf(MEDIA_PASSWORD));
  });

  it("quotes the tunnel token so it cannot break out of the shell script", () => {
    expect(userData()).toContain(`cloudflared service install 'tok'\\''en;rm -rf /'`);
  });

  it("stays under Hetzner's 32 KiB user-data limit", () => {
    expect(new TextEncoder().encode(userData()).length).toBeLessThan(32 * 1024);
  });

  it("rejects a password or image that could break the shell script it is written into", () => {
    expect(() => bootScript({ password: 'pass"word12345' })).toThrow();
    expect(() => bootScript({ password: "short" })).toThrow();
    expect(() => bootScript({ image: `${image}; reboot` })).toThrow();
  });
});
