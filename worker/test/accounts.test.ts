import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createUser, login, updateUser } from "../src/accounts";

const PASSWORD = "correct-horse-battery";
const db = env.DB;

beforeEach(async () => {
  for (const table of ["sessions", "users"]) await db.prepare(`DELETE FROM ${table}`).run();
});

describe("accounts", () => {
  it("locks an account for fifteen minutes after five wrong passwords, even for the right one", async () => {
    await add("ana@example.com", "admin", PASSWORD);

    for (let attempt = 0; attempt < 5; attempt++)
      expect(await login(db, "ana@example.com", "wrong-password-1")).toEqual({ ok: false });

    expect(await login(db, "ana@example.com", PASSWORD)).toEqual({ ok: false });

    await db
      .prepare("UPDATE users SET locked_until = ?")
      .bind(new Date(Date.now() - 1000).toISOString())
      .run();

    expect(await login(db, "ana@example.com", PASSWORD)).toMatchObject({ ok: true, role: "admin" });
  });

  it("invites a scheduler without a password, who cannot sign in or become admin until one is set", async () => {
    const id = await add("bo@example.com", "scheduler");
    expect(await login(db, "bo@example.com", "")).toEqual({ ok: false });

    expect(await updateUser(db, id, { role: "admin" })).toMatchObject({
      ok: false,
      notice: { code: "auth.pending_promotion" },
    });

    expect(await updateUser(db, id, { role: "admin", password: PASSWORD })).toEqual({ ok: true });
  });

  it("keeps the last active admin", async () => {
    const id = await add("ana@example.com", "admin", PASSWORD);

    expect(await updateUser(db, id, { active: false })).toMatchObject({
      ok: false,
      notice: { code: "auth.last_admin" },
    });

    expect(await updateUser(db, id, { role: "scheduler" })).toMatchObject({ ok: false, status: 409 });
    await add("cy@example.com", "admin", PASSWORD);
    expect(await updateUser(db, id, { active: false })).toEqual({ ok: true });
  });

  it("refuses an invalid email, role or short password", async () => {
    expect(await createUser(db, { email: "not-an-email", role: "admin", password: PASSWORD }, "t")).toMatchObject({
      status: 422,
    });

    expect(await createUser(db, { email: "a@b.cz", role: "owner", password: PASSWORD }, "t")).toMatchObject({
      status: 422,
    });

    expect(await createUser(db, { email: "a@b.cz", role: "admin", password: "short" }, "t")).toMatchObject({
      notice: { code: "auth.invalid_password" },
    });
  });
});

async function add(email: string, role: "admin" | "scheduler", password?: string) {
  const result = await createUser(db, { email, role, password }, "test");
  if (!result.ok) throw new Error(result.error);

  return result.id;
}
