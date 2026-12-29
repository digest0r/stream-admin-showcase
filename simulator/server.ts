/**
 * Everything the Worker talks to on a stream day, on one local port: a pretend Hetzner Cloud and the media server on
 * the machine it "rents". It also plays Cloudflare's minute cron, which `wrangler dev` does not run by itself.
 */
import { createServer, type IncomingMessage } from "node:http";
import { SimulatedCloud } from "./cloud.ts";

const PORT = Number(process.env.PORT ?? 9000);
const CRON_URL = process.env.CRON_URL ?? "http://localhost:8787/__scheduled?cron=*+*+*+*+*";
const seconds = (name: string, fallback: number) => Number(process.env[name] ?? fallback) * 1000;

const cloud = new SimulatedCloud({
  bootMs: seconds("BOOT_SECONDS", 20),
  downloadMs: seconds("DOWNLOAD_SECONDS", 15),
  videoMs: seconds("VIDEO_SECONDS", 120),
});

createServer(async (incoming, outgoing) => {
  try {
    const { status, body } = cloud.handle({
      method: incoming.method ?? "GET",
      path: incoming.url ?? "/",
      authorization: incoming.headers.authorization,
      body: await text(incoming),
    });

    outgoing.writeHead(status, { "Content-Type": "application/json" });
    outgoing.end(body === undefined ? undefined : JSON.stringify(body));
  } catch (error) {
    outgoing.writeHead(400, { "Content-Type": "application/json" });
    outgoing.end(JSON.stringify({ error: { code: "invalid_input", message: (error as Error).message } }));
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Simulated Hetzner Cloud and media server on http://localhost:${PORT}`));

scheduleTick();

/** Calls the Worker's scheduled handler at the start of every minute. */
function scheduleTick() {
  setTimeout(
    () => {
      void fetch(CRON_URL).catch(() => console.log("Cron tick skipped: the Worker does not answer yet"));
      scheduleTick();
    },
    60_000 - (Date.now() % 60_000),
  );
}

async function text(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}
