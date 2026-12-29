import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import app from "../src/index";
import { insertKey } from "../src/stream-keys/store";
import { addUser, bindings, login, PASSWORD, request, storedPasswordHash, useAuthFixture } from "./auth-fixture";

useAuthFixture();

describe("application authentication", () => {
  it("writes password hashes within the hosted Workers PBKDF2 limit", () => {
    expect(storedPasswordHash()).toMatch(/^pbkdf2-sha256\$100000\$/);
  });

  it("reports the Access identity without treating it as an app login", async () => {
    const response = await request("person@example.com", "/api/auth/context");

    expect(await response.json()).toEqual({
      accessEmail: "person@example.com",
      authenticated: false,
      needsPassword: false,
      user: null,
    });
  });

  it("binds login to the Access email and creates a seven-day secure session", async () => {
    await addUser("admin@example.com", "admin");

    const mismatch = await request("admin@example.com", "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "other@example.com", password: PASSWORD }),
    });

    expect(mismatch.status).toBe(401);

    const response = await request("admin@example.com", "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "ADMIN@example.com", password: PASSWORD }),
    });

    expect(response.status).toBe(200);
    const cookie = response.headers.get("Set-Cookie")!;
    expect(cookie).toContain("__Host-stream-admin-session=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Max-Age=604800");
  });

  it("revokes sessions when an admin changes an account", async () => {
    const adminId = await addUser("admin@example.com", "admin");
    const viewerId = await addUser("viewer@example.com", "scheduler");
    const adminCookie = await login("admin@example.com");
    const viewerCookie = await login("viewer@example.com");

    const changed = await request(
      "admin@example.com",
      `/api/users/${viewerId}`,
      { method: "PATCH", body: JSON.stringify({ active: false }) },
      adminCookie,
    );

    expect(changed.status).toBe(204);
    expect((await request("viewer@example.com", "/api/auth/me", {}, viewerCookie)).status).toBe(401);

    const lastAdmin = await request(
      "admin@example.com",
      `/api/users/${adminId}`,
      { method: "PATCH", body: JSON.stringify({ role: "scheduler" }) },
      adminCookie,
    );

    expect(lastAdmin.status).toBe(409);
  });
});

describe("scheduler invitations", () => {
  const admin = "admin@example.com";
  const viewer = "viewer@example.com";
  const setupPath = "/api/auth/setup-password";

  const setup = (password = PASSWORD, origin = "http://localhost") => ({
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: viewer, password }),
  });

  async function invite() {
    await addUser(admin, "admin");
    const cookie = await login(admin);

    const response = await request(
      admin,
      "/api/users",
      { method: "POST", body: JSON.stringify({ email: viewer.toUpperCase(), role: "scheduler" }) },
      cookie,
    );

    expect(response.status).toBe(201);
    return { cookie, ...(await response.json<{ id: string }>()) };
  }

  it("only lets the invited Access identity set a password once and signs them in", async () => {
    await invite();
    const context = await request(viewer, "/api/auth/context");
    expect(await context.json()).toMatchObject({ authenticated: false, needsPassword: true });
    expect(context.headers.get("Cache-Control")).toBe("no-store");
    expect((await request("other@example.com", setupPath, setup())).status).toBe(409);
    expect((await request(viewer, setupPath, setup(PASSWORD, "https://other.example.com"))).status).toBe(403);
    expect((await request(viewer, setupPath, setup("short"))).status).toBe(422);
    const claims = await Promise.all([request(viewer, setupPath, setup()), request(viewer, setupPath, setup())]);
    expect(claims.map(({ status }) => status).sort()).toEqual([200, 409]);
    const response = claims.find(({ ok }) => ok)!;
    expect(await response.json()).toEqual({ user: { email: viewer, role: "scheduler" } });
    const cookie = response.headers.get("Set-Cookie")!.split(";")[0]!;
    expect((await request(viewer, "/api/auth/me", {}, cookie)).status).toBe(200);
    expect((await request(viewer, "/api/settings", {}, cookie)).status).toBe(403);
    expect(await (await request(viewer, "/api/auth/context")).json()).toMatchObject({ needsPassword: false });
    expect((await request(viewer, setupPath, setup("another-long-password"))).status).toBe(409);
    await login(viewer);
  });

  it("does not allow setup without Access, for admins, or for disabled invitations", async () => {
    const { cookie, id } = await invite();
    expect((await app.request(setupPath, setup(), bindings())).status).toBe(401);
    expect((await request(admin, setupPath, setup())).status).toBe(409);
    const createAdmin = { method: "POST", body: JSON.stringify({ email: "new@example.com", role: "admin" }) };
    expect((await request(admin, "/api/users", createAdmin, cookie)).status).toBe(422);

    const patch = (body: object) =>
      request(admin, `/api/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }, cookie);

    expect((await patch({ role: "admin" })).status).toBe(409);
    expect((await patch({ active: false })).status).toBe(204);
    expect(await (await request(viewer, "/api/auth/context")).json()).toMatchObject({ needsPassword: false });
    expect((await request(viewer, setupPath, setup())).status).toBe(409);
    expect((await patch({ active: true })).status).toBe(204);
    expect((await patch({ password: PASSWORD })).status).toBe(204);
    expect((await request(viewer, setupPath, setup())).status).toBe(409);
    await login(viewer);
  });
});

it("reveals one stored key only to signed-in admins and never caches it", async () => {
  const admin = "admin@example.com";
  const viewer = "viewer@example.com";
  await addUser(admin, "admin");
  await addUser(viewer, "scheduler");
  const adminCookie = await login(admin);
  const viewerCookie = await login(viewer);

  const key = "a1b2-c3d4-e5f6";

  const stored = await insertKey(
    bindings(),
    { date: "2099-01-01", network: "beta", key, eventUrl: "", account: "Test account" },
    { source: "admin" },
  );

  if (!stored.ok) throw new Error("Could not insert test key");

  const { id } = stored.row;
  const path = `/api/stream-keys/${id}/reveal`;
  const post = { method: "POST" };

  expect((await request(admin, path, post)).status).toBe(401);
  expect((await request(viewer, path, post, viewerCookie)).status).toBe(403);
  const revealed = await request(admin, path, post, adminCookie);
  expect(revealed.status).toBe(200);
  expect(revealed.headers.get("Cache-Control")).toBe("no-store");
  expect(await revealed.json()).toEqual({ key });

  await env.DB.prepare("UPDATE stream_keys SET status = 'purged', key_ciphertext = NULL, key_iv = NULL WHERE id = ?")
    .bind(id)
    .run();

  const purged = await request(admin, path, post, adminCookie);
  expect(purged.status).toBe(404);
  expect(await purged.json()).toMatchObject({ notice: { code: "keys.unavailable" } });
});
