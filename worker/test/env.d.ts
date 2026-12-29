import type { D1Migration } from "@cloudflare/vitest-pool-workers/config";
import type { Bindings } from "../src/env";

declare module "cloudflare:test" {
  interface ProvidedEnv extends Bindings {
    MIGRATIONS: D1Migration[];
  }
}
