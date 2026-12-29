import { env, fetchMock } from "cloudflare:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, beforeEach, expect } from "vitest";
import { hashPassword } from "../src/accounts";
import type { Bindings } from "../src/env";
import app from "../src/index";

/** Shared setup for the login and role tests: a fake Access team that signs identity tokens. */

export const TEAM = "https://auth.example.com";

export const AUDIENCE = "auth-tests";
export const PASSWORD = "long-test-password";
let privateKey: CryptoKey;
let passwordHash: string;

/** The PBKDF2 hash of PASSWORD, made once per file. */
export const storedPasswordHash = () => passwordHash;

/** Registers the hooks every auth test file needs: a signing key Access trusts, empty user and key tables. */
export function useAuthFixture() {
  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: "auth", alg: "RS256", use: "sig" };
    fetchMock.activate();
    fetchMock.disableNetConnect();

    fetchMock
      .get(TEAM)
      .intercept({ path: "/cdn-cgi/access/certs" })
      .reply(200, { keys: [jwk] })
      .persist();

    passwordHash = await hashPassword(PASSWORD);
  });

  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM sessions").run();
    await env.DB.prepare("DELETE FROM users").run();
    await env.DB.prepare("DELETE FROM stream_keys").run();
    await env.DB.prepare("DELETE FROM stream_events").run();
  });
}

export const bindings = () =>
  ({
    ...env,
    ACCESS_AUDIENCE: AUDIENCE,
    ACCESS_TEAM_DOMAIN: TEAM,
    DEV_DISABLE_ACCESS: "false",
  }) as Bindings;

export async function accessToken(email: string) {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: "RS256", kid: "auth" })
    .setIssuer(TEAM)
    .setAudience(AUDIENCE)
    .setExpirationTime("5m")
    .sign(privateKey);
}

export async function request(email: string, path: string, init: RequestInit = {}, cookie?: string) {
  return app.request(
    path,
    {
      ...init,
      headers: {
        ...init.headers,
        "Cf-Access-Jwt-Assertion": await accessToken(email),
        ...(cookie ? { Cookie: cookie } : {}),
      },
    },
    bindings(),
  );
}

export async function addUser(email: string, role: "admin" | "scheduler") {
  const id = crypto.randomUUID();

  await env.DB.prepare("INSERT INTO users (id, email, role, password_hash, created_by) VALUES (?, ?, ?, ?, 'test')")
    .bind(id, email, role, passwordHash)
    .run();

  return id;
}

export async function login(email: string) {
  const response = await request(email, "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });

  expect(response.status).toBe(200);
  return response.headers.get("Set-Cookie")!.split(";")[0]!;
}
