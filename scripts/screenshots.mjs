// Retakes the README's screenshots: `pnpm screenshots`, about seven minutes, needs Google Chrome.
// Starts the app and the live demo, photographs the screens while the stream is on, and stops the app again.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import sharp from "sharp";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const VARS = `${ROOT}worker/.dev.vars`;
const PORTS = [5173, 8787, 9000];
const APP = "http://localhost:5173";
const WIDTH = 1280;

/** Screen, viewport height and file name. The Today screen comes first: it has to be caught live. */
const DURING = [
  ["today", 1060, "today-live"],
  ["schedule", 470, "schedule"],
  ["videos", 520, "videos"],
  ["setup", 880, "setup"],
];

const AFTER = [["history", 880, "history"]];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const busy = await Promise.all(PORTS.map(inUse));
if (busy.includes(true)) {
  console.error(`Port ${PORTS.filter((_, i) => busy[i]).join(", ")} is in use. Stop the running app first.`);
  process.exit(1);
}

// Before the wait of several minutes, so a missing browser is found at once.
const browser = await chromium.launch({ channel: "chrome" });
let app;
process.on("exit", stopApp);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(130));

try {
  prepareVars();
  // A process group of its own, so that everything `pnpm dev` starts can be stopped together.
  app = spawn("pnpm", ["dev"], { cwd: ROOT, stdio: "ignore", detached: true });
  await until("the app to start", 90, async () => (await today()) !== null);

  const demo = spawnSync("pnpm", ["demo:live"], { cwd: ROOT, encoding: "utf8" });
  if (demo.status !== 0) throw new Error(`The live demo did not start:\n${demo.stdout}${demo.stderr}`);

  console.log("The stream starts in about four minutes.");
  await until("the stream to go live", 420, async () => (await today())?.phase === "live");
  await sleep(30_000);
  await take(DURING);

  console.log("Waiting for the end of the stream.");
  await until("the stream to end", 300, async () => (await today())?.event?.status === "DONE");
  await take(AFTER);
} finally {
  await browser.close();
}
process.exit(0);

async function take(shots) {
  for (const [screen, height, name] of shots) {
    const page = await browser.newPage({ viewport: { width: WIDTH, height }, deviceScaleFactor: 1.5, locale: "en-GB" });
    await page.goto(`${APP}/#${screen}`);
    await page.waitForLoadState("networkidle");
    await sleep(1_500);
    const image = await page.screenshot();
    await page.close();

    // 256 colours are enough for these flat screens and make the file about a third of the size.
    const small = await sharp(image).png({ palette: true, effort: 10, dither: 0 }).toBuffer();
    writeFileSync(`${ROOT}docs/screenshots/${name}.png`, small);
    console.log(`${name}.png  ${Math.round(image.length / 1024)} kB -> ${Math.round(small.length / 1024)} kB`);
  }
}

/** The Today view, or null while the app does not answer. */
async function today() {
  try {
    const response = await fetch(`${APP}/api/today`);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function until(what, seconds, done) {
  const deadline = Date.now() + seconds * 1000;

  while (!(await done())) {
    if (Date.now() > deadline) throw new Error(`Gave up waiting for ${what}.`);
    await sleep(2_000);
  }
}

/** The README's setup step, when it was skipped: the example variables and an encryption key. */
function prepareVars() {
  if (!existsSync(VARS)) copyFileSync(`${VARS}.example`, VARS);
  const text = readFileSync(VARS, "utf8");
  if (!/^MASTER_KEY=./m.test(text))
    writeFileSync(VARS, `${text.trimEnd()}\nMASTER_KEY=${randomBytes(32).toString("base64")}\n`);
  spawnSync("pnpm", ["--filter", "@stream-admin/worker", "d1:migrate:local"], { cwd: ROOT });
}

function inUse(port) {
  return new Promise((resolve) => {
    const socket = connect(port, "localhost");
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

function stopApp() {
  try {
    if (app?.pid) process.kill(-app.pid);
  } catch {
    // Already stopped.
  }
}
