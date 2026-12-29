/** The cron tick: the hard-stop sweep, the active run's refresh, then deciding and driving today's stream event. */

import { reportAlert } from "../alerts";
import { readConfig } from "../config";
import type { Bindings } from "../env";
import { notice } from "../notices";
import { readActiveRun, sweepDue, sweepExpired } from "../runs";
import { zonedParts } from "./day";
import { decide } from "./decide";
import { type Clock, driveDay, realClock } from "./drive";

export { decide, describeToday, readDecision } from "./decide";
export { type Clock, driveDay } from "./drive";

export async function runTick(env: Bindings, clock: Clock = realClock): Promise<void> {
  const started = clock.now();

  // If the idle optimisation fails, check Hetzner anyway.
  if (await sweepDue(env.DB, started).catch(() => true)) await sweepExpired(env, started, clock.sleep);

  const config = await readConfig(env.DB);

  // Reading the active run moves it to READY once its server answers.
  await readActiveRun(env, config).catch((error) => console.error(`refresh failed: ${(error as Error).message}`));

  const { schedule } = config;
  if (!schedule.autoMode) return;

  const date = zonedParts(started, schedule.timeZone).date;

  try {
    await decide(env, config, date, started);
  } catch (error) {
    console.error(`automation decision failed: ${(error as Error).message}`);
    return;
  }

  try {
    await driveDay(env, config, date, started, clock);
  } catch (error) {
    console.error(`automation tick failed: ${(error as Error).message}`);
    await reportAlert(env, `tick:${date}`, notice("alert.tick_failed"), date);
  }
}
