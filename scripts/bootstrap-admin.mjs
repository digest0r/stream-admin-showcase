import { spawn } from "node:child_process";
import { pbkdf2, randomBytes } from "node:crypto";

const email = (process.argv[2] ?? "").trim().toLowerCase();
const flag = process.argv[3];
const reset = flag === "--reset-password";
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || process.argv.length !== (flag ? 4 : 3) || (flag && !reset)) {
  console.error("Usage: pnpm user:bootstrap you@example.com [--reset-password]");
  process.exit(1);
}
const quoted = (value) => `'${value.replaceAll("'", "''")}'`;

function hiddenQuestion(prompt) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || !process.stdin.setRawMode) return reject(new Error("Run this command in a terminal"));
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    let value = "";
    const finish = () => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off("data", onData);
      process.stdout.write("\n");
      resolve(value);
    };
    const onData = (input) => {
      for (const key of input) {
        if (key === "\r" || key === "\n") return finish();
        if (key === "\u0003") {
          process.stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (key === "\u007f") value = value.slice(0, -1);
        else value += key;
      }
    };
    process.stdin.on("data", onData);
  });
}

const password = await hiddenQuestion(reset ? "New admin password: " : "Initial admin password: ");
if (password.length < 12 || password.length > 256) {
  console.error("Password must be between 12 and 256 characters.");
  process.exit(1);
}
const confirmation = await hiddenQuestion("Repeat password: ");
if (password !== confirmation) {
  console.error("Passwords do not match.");
  process.exit(1);
}

// Keep in sync with worker/src/accounts (hosted Workers Web Crypto limit).
const iterations = 100_000;
const salt = randomBytes(16);
const digest = await new Promise((resolve, reject) =>
  pbkdf2(password, salt, iterations, 32, "sha256", (error, value) => (error ? reject(error) : resolve(value))),
);
const hash = `pbkdf2-sha256$${iterations}$${salt.toString("base64")}$${digest.toString("base64")}`;
const sql = reset
  ? `UPDATE users
SET password_hash = ${quoted(hash)}, failed_attempts = 0, locked_until = NULL,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE email = ${quoted(email)} AND role = 'admin' AND active = 1;
DELETE FROM sessions WHERE user_id = (
  SELECT id FROM users WHERE email = ${quoted(email)} AND role = 'admin' AND active = 1
);`
  : `INSERT INTO users (id, email, role, password_hash, created_by)
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-a' || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6))), ${quoted(email)}, 'admin', ${quoted(hash)}, 'bootstrap'
WHERE NOT EXISTS (SELECT 1 FROM users);`;

const changes = await runSql(sql);
if (changes !== 1) {
  console.error(
    reset ? "No active admin matches that email." : "An account already exists; bootstrap made no changes.",
  );
  process.exit(1);
}
console.log(reset ? "Admin password reset and sessions revoked." : "Initial admin account created.");

/** Runs SQL on the remote D1 database and returns the first statement's changed rows; exits on failure. */
async function runSql(command) {
  const child = spawn(
    "pnpm",
    [
      "--filter",
      "@stream-admin/worker",
      "exec",
      "wrangler",
      "d1",
      "execute",
      "stream-admin",
      "--remote",
      "--json",
      "--command",
      command,
      "--config",
      "wrangler.toml",
    ],
    { stdio: ["inherit", "pipe", "inherit"] },
  );
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    output += chunk;
  });
  const code = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  if (code !== 0) process.exit(code ?? 1);
  const results = JSON.parse(output);
  if (results.some((result) => !result.success)) process.exit(1);
  return results[0]?.meta?.changes;
}
