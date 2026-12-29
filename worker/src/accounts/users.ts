/** Application accounts (ADR-0006): login with lockout, invitations, and the rules for changing a user. */
import { failure, type Notice, notice } from "../notices";
import {
  activeAdminCount,
  createSession,
  hashPassword,
  normalizeEmail,
  passwordIsValid,
  type Role,
  revokeUserSessions,
  verifyPassword,
} from "./index";

type Session = Awaited<ReturnType<typeof createSession>>;

export type LoginResult = { ok: true; session: Session; email: string; role: Role } | { ok: false };

type Failure = { ok: false; status: 404 | 409 | 422; error: string; notice: Notice };

/** Failed logins in a row that lock an account, and for how long. */
const MAX_FAILED_LOGINS = 5;

const LOCKOUT_MS = 15 * 60_000;

const isRole = (value: unknown): value is Role => value === "admin" || value === "scheduler";
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Checks the password of the account bound to the Access identity. Five wrong passwords in a row lock the account for
 * fifteen minutes; a locked, inactive or invited (no password yet) account never signs in.
 */
export async function login(db: D1Database, accessEmail: string, password: string): Promise<LoginResult> {
  const row = await db
    .prepare("SELECT id, email, role, password_hash, active, failed_attempts, locked_until FROM users WHERE email = ?")
    .bind(accessEmail)
    .first<{
      id: string;
      email: string;
      role: Role;
      password_hash: string;
      active: number;
      failed_attempts: number;
      locked_until: string | null;
    }>();

  const now = Date.now();
  const locked = !!row?.locked_until && Date.parse(row.locked_until) > now;
  const valid = !!row?.active && !locked && (await verifyPassword(password, row.password_hash));

  if (!valid) {
    if (row?.active && row.password_hash && !locked) {
      const attempts = row.failed_attempts + 1;
      const lockedOut = attempts >= MAX_FAILED_LOGINS;

      await db
        .prepare("UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?")
        .bind(lockedOut ? 0 : attempts, lockedOut ? new Date(now + LOCKOUT_MS).toISOString() : null, row.id)
        .run();
    }

    return { ok: false };
  }

  await db.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?").bind(row.id).run();

  return {
    ok: true,
    session: await createSession(db, row.id),
    email: row.email,
    role: row.role,
  };
}

export async function listUsers(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT id, email, role, active, password_hash = '' AS needs_password, created_at, updated_at, created_by
       FROM users ORDER BY email`,
    )
    .all<{
      id: string;
      email: string;
      role: Role;
      active: number;
      needs_password: number;
      created_at: string;
      updated_at: string;
      created_by: string;
    }>();

  return results.map((user) => ({
    id: user.id,
    email: user.email,
    role: user.role,
    active: !!user.active,
    needsPassword: !!user.needs_password,
    createdAt: user.created_at,
    updatedAt: user.updated_at,
    createdBy: user.created_by,
  }));
}

/**
 * Adds an account. A scheduler without a password is an invitation: the person sets it after signing in through
 * Access. Admins always need a password.
 */
export async function createUser(
  db: D1Database,
  input: { email?: unknown; role?: unknown; password?: unknown },
  createdBy: string,
): Promise<{ ok: true; id: string } | Failure> {
  if (typeof input.email !== "string" || !EMAIL.test(normalizeEmail(input.email)) || !isRole(input.role))
    return failure(422, notice("auth.invalid_user"));

  const invite = input.role === "scheduler" && input.password === undefined;

  if (!invite && (typeof input.password !== "string" || !passwordIsValid(input.password)))
    return failure(422, notice("auth.invalid_password"));

  const passwordHash = typeof input.password === "string" ? await hashPassword(input.password) : "";
  const id = crypto.randomUUID();

  try {
    await db
      .prepare("INSERT INTO users (id, email, role, password_hash, created_by) VALUES (?, ?, ?, ?, ?)")
      .bind(id, normalizeEmail(input.email), input.role, passwordHash, createdBy)
      .run();
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE")) return failure(409, notice("auth.invalid_user"));

    throw error;
  }

  return { ok: true, id };
}

/**
 * Changes role, active flag or password. The last active admin cannot be demoted or disabled, and an invited scheduler
 * cannot become admin before a password is set. Every change signs the user out everywhere.
 */
export async function updateUser(
  db: D1Database,
  id: string,
  patch: { role?: unknown; active?: unknown; password?: unknown },
): Promise<{ ok: true } | Failure> {
  const current = await db
    .prepare("SELECT id, role, active, password_hash = '' AS invited FROM users WHERE id = ?")
    .bind(id)
    .first<{ id: string; role: Role; active: number; invited: number }>();

  if (!current) return failure(404, notice("http.not_found"));

  if (patch.role !== undefined && !isRole(patch.role)) return failure(422, notice("auth.invalid_user"));

  if (patch.active !== undefined && typeof patch.active !== "boolean") return failure(422, notice("auth.invalid_user"));

  if (patch.password !== undefined && (typeof patch.password !== "string" || !passwordIsValid(patch.password)))
    return failure(422, notice("auth.invalid_password"));

  const nextRole = patch.role ?? current.role;
  const nextActive = patch.active ?? !!current.active;

  if (
    current.role === "admin" &&
    current.active &&
    (nextRole !== "admin" || !nextActive) &&
    (await activeAdminCount(db)) <= 1
  )
    return failure(409, notice("auth.last_admin"));

  const sets: string[] = [];
  const values: unknown[] = [];

  if (patch.role !== undefined) {
    sets.push("role = ?");
    values.push(patch.role);
  }

  if (patch.active !== undefined) {
    sets.push("active = ?");
    values.push(patch.active ? 1 : 0);
  }

  if (typeof patch.password === "string") {
    sets.push("password_hash = ?", "failed_attempts = 0", "locked_until = NULL");
    values.push(await hashPassword(patch.password));
  }

  if (!sets.length) return failure(422, notice("auth.invalid_user"));

  sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");

  try {
    const requiresPassword = patch.role === "admin" && patch.password === undefined;
    const guard = requiresPassword ? " AND password_hash <> ''" : "";

    // The target may have been promoted while this request was hashing a password.
    const updated = await db
      .prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ? AND role = ?${guard}`)
      .bind(...values, current.id, current.role)
      .run();

    if (!updated.meta.changes) {
      if (requiresPassword && current.invited) return failure(409, notice("auth.pending_promotion"));

      return failure(404, notice("http.not_found"));
    }
  } catch (error) {
    // A database trigger is the last line of defence for the last-admin rule.
    if (error instanceof Error && error.message.includes("last active admin"))
      return failure(409, notice("auth.last_admin"));

    throw error;
  }

  await revokeUserSessions(db, current.id);
  return { ok: true };
}
