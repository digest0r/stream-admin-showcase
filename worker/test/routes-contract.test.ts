import { expect, it } from "vitest";
import authEndpoints from "../../web/src/api/auth.ts?raw";
import automationEndpoints from "../../web/src/api/automation.ts?raw";
import historyEndpoints from "../../web/src/api/history.ts?raw";
import keysEndpoints from "../../web/src/api/keys.ts?raw";
import runsEndpoints from "../../web/src/api/runs.ts?raw";
import scheduleEndpoints from "../../web/src/api/schedule.ts?raw";
import settingsEndpoints from "../../web/src/api/settings.ts?raw";
import usersEndpoints from "../../web/src/api/users.ts?raw";
import videosEndpoints from "../../web/src/api/videos.ts?raw";
import app from "../src/index";

/** Every API path the dashboard calls must be a Worker route, so a renamed route cannot silently break a screen. */
// Every endpoint module of web/src/api/; a new one must be added here.
const endpointModules = [
  authEndpoints,
  automationEndpoints,
  historyEndpoints,
  keysEndpoints,
  runsEndpoints,
  scheduleEndpoints,
  settingsEndpoints,
  usersEndpoints,
  videosEndpoints,
];

it("serves every API path the dashboard calls", () => {
  const source = endpointModules.join("\n");
  const called = [...new Set(source.match(/\/api\/[a-z/-]*[a-z]/g) ?? [])];
  const routed = app.routes.filter((route) => route.method !== "ALL").map((route) => route.path);
  const missing = called.filter((path) => !routed.some((route) => route === path || route.startsWith(`${path}/`)));
  expect(called.length).toBeGreaterThan(10);
  expect(missing).toEqual([]);
});
