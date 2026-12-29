import { getPlatformProxy } from "wrangler";
import { connectSimulator, seedDemo, startLiveDemo } from "./demo";

const local = await getPlatformProxy({ remoteBindings: false });

try {
  if (local.env.DEV_DISABLE_ACCESS !== "true" || !local.env.MASTER_KEY) {
    throw new Error("Set DEV_DISABLE_ACCESS=true and a development MASTER_KEY in worker/.dev.vars first.");
  }

  await connectSimulator(local.env);
  console.log("Demo data", await seedDemo(local.env));
  if (process.argv.includes("--live")) console.log("Live demo", await startLiveDemo(local.env));
} finally {
  await local.dispose();
}
