import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const envFile = ".env.local";
const {
  CONVEX_DEPLOYMENT: deployment,
  CONVEX_DEPLOY_KEY: deployKey,
  CONVEX_DEPLOYMENT_TOKEN: deploymentToken,
} = parseEnv(readFileSync(envFile, "utf8"));
const isLocal = deployment?.startsWith("anonymous:") || deployment?.startsWith("local:");

if (!isLocal || deployKey || deploymentToken) {
  throw new Error(
    "Select a local Convex deployment in .env.local before seeding the demo catalog.",
  );
}

const result = spawnSync("convex", ["run", "seed:seed", "--env-file", envFile], {
  stdio: "inherit",
});
if (result.error) {
  throw result.error;
}
process.exitCode = result.status ?? 1;
