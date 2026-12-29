import { fileURLToPath } from "node:url";
import { defineWorkersConfig, readD1Migrations } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig(async () => {
  const migrations = await readD1Migrations(fileURLToPath(new URL("./migrations", import.meta.url)));

  return {
    test: {
      setupFiles: ["./test/apply-migrations.ts"],
      poolOptions: {
        workers: {
          // One runtime for every test file: starting one workerd per file is most of the time on small CI runners.
          singleWorker: true,
          wrangler: { configPath: "./wrangler.toml" },
          miniflare: {
            // Tests must not depend on a built dashboard (CI runs tests before the build).
            assets: {
              directory: fileURLToPath(new URL("./test/assets", import.meta.url)),
              binding: "ASSETS",
              routerConfig: { invoke_user_worker_ahead_of_assets: false },
            },
            bindings: {
              MIGRATIONS: migrations,
              // 32 zero bytes, base64. Test key only.
              MASTER_KEY: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
              ACCESS_AUDIENCE: "test-audience",
              ACCESS_TEAM_DOMAIN: "https://team.example.com",
              INTAKE_SECRET: "intake-secret-for-tests",
              INTAKE_HOSTNAME: "intake.example.com",
              // A local .dev.vars must not switch the Access guard off or point the tests at the simulator.
              DEV_DISABLE_ACCESS: "false",
              HETZNER_API_URL: "",
            },
          },
        },
      },
    },
  };
});
