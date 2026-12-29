/** Accounts: password hashing, sessions and invitations (ADR-0006); user rules are in `users.ts`. */
import { getCookie } from "hono/cookie";

export { createUser, type LoginResult, listUsers, login, updateUser } from "./users";

export type Role = "admin" | "scheduler";
export type AppUser = { id: string; email: string; role: Role };
type SessionContext = { req: { raw: Request }; env: { DB: D1Database } };

export const SESSION_COOKIE = "__Host-stream-admin-session";
export const SESSION_SECONDS = 7 * 24 * 60 * 60;

// Hosted Workers cap Web Crypto PBKDF2 at 100,000 iterations.
const PASSWORD_ITERATIONS = 100_000;

const MIN_PASSWORD_LENGTH = 12;
const base64ToBytes = (value: string) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const passwordIsValid = (password: string) => password.length >= MIN_PASSWORD_LENGTH && password.length <= 256;

export async function hashPassword(password: string): Promise<string> {
  if (!passwordIsValid(password)) throw new Error("invalid password");

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const digest = await derivePassword(password, salt, PASSWORD_ITERATIONS);
  return `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(digest)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algorithm, rawIterations, rawSalt, rawDigest, extra] = stored.split("$");
  const iterations = Number(rawIterations);

  if (
    algorithm !== "pbkdf2-sha256" ||
    extra !== undefined ||
    !Number.isSafeInteger(iterations) ||
    iterations < 100_000 ||
    iterations > 2_000_000 ||
    !rawSalt ||
    !rawDigest
  )
    return false;

  try {
    const expected = base64ToBytes(rawDigest);
    const actual = await derivePassword(password, base64ToBytes(rawSalt), iterations);
    if (actual.length !== expected.length) return false;

    let difference = 0;
    for (let index = 0; index < actual.length; index++) difference |= actual[index]! ^ expected[index]!;
    return difference === 0;
  } catch {
    return false;
  }
}

export async function createSession(db: D1Database, userId: string) {
  const { token, expires } = newSession();

  await db
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await tokenHash(token), userId, expires.toISOString())
    .run();

  return { token, expires };
}

// An empty hash is a pending invitation, never a valid password.
export async function pendingScheduler(db: D1Database, email: string) {
  return db
    .prepare("SELECT id FROM users WHERE email = ? AND role = 'scheduler' AND active = 1 AND password_hash = ''")
    .bind(email)
    .first<{ id: string }>();
}

export async function claimScheduler(db: D1Database, userId: string, password: string) {
  const passwordHash = await hashPassword(password);
  const { token, expires } = newSession();

  // The freshly salted hash binds session creation to the update in this batch.
  const [updated] = await db.batch([
    db
      .prepare(
        `UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ? AND role = 'scheduler' AND active = 1 AND password_hash = ''`,
      )
      .bind(passwordHash, userId),
    db
      .prepare(
        `INSERT INTO sessions (token_hash, user_id, expires_at)
         SELECT ?, id, ? FROM users WHERE id = ? AND password_hash = ?`,
      )
      .bind(await tokenHash(token), expires.toISOString(), userId, passwordHash),
  ]);

  return updated.meta.changes === 1 ? { token, expires } : null;
}

export async function deleteSession(db: D1Database, token: string | undefined): Promise<void> {
  if (token)
    await db
      .prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(await tokenHash(token))
      .run();
}

export async function sessionUser(context: SessionContext): Promise<AppUser | null> {
  const token = getCookie(context as never, SESSION_COOKIE);
  if (!token) return null;

  const hash = await tokenHash(token);

  const row = await context.env.DB.prepare(
    `SELECT users.id, users.email, users.role
       FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND users.active = 1`,
  )
    .bind(hash, new Date().toISOString())
    .first<{ id: string; email: string; role: Role }>();

  if (!row) {
    await context.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(hash).run();
    return null;
  }

  await context.env.DB.prepare(
    "UPDATE sessions SET last_used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE token_hash = ?",
  )
    .bind(hash)
    .run();

  return { id: row.id, email: row.email, role: row.role };
}

export async function revokeUserSessions(db: D1Database, userId: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
}

export async function activeAdminCount(db: D1Database): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1")
    .first<{ count: number }>();

  return row?.count ?? 0;
}

export const sessionToken = (request: Request) => {
  const cookie = request.headers.get("Cookie") ?? "";
  const prefix = `${SESSION_COOKIE}=`;

  return cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
};

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

async function derivePassword(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);

  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
      material,
      256,
    ),
  );
}

async function tokenHash(token: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
}

function newSession() {
  const token = bytesToBase64(crypto.getRandomValues(new Uint8Array(32)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

  const expires = new Date(Date.now() + SESSION_SECONDS * 1000);
  return { token, expires };
}
