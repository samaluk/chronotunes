import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vite-plus/test";

const seedScript = fileURLToPath(new URL("./seed-local.ts", import.meta.url));

test.for(["CONVEX_DEPLOY_KEY", "CONVEX_DEPLOYMENT_TOKEN"])(
  "refuses %s in the local seed configuration",
  (credentialName) => {
    const cwd = mkdtempSync(path.join(tmpdir(), "chronotunes-seed-"));
    try {
      writeFileSync(
        path.join(cwd, ".env.local"),
        `CONVEX_DEPLOYMENT=anonymous:anonymous-chronotunes\n${credentialName}=test-token\n`,
      );
      const result = spawnSync(process.execPath, [seedScript], {
        cwd,
        encoding: "utf8",
        env: { PATH: cwd },
      });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Select a local Convex deployment");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  },
);
