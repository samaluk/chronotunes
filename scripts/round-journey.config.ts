import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  projects: [
    { name: "multiplayer", testMatch: "round-journey.ts" },
    { name: "recovery", testMatch: "host-recovery.ts", fullyParallel: true },
  ],
  forbidOnly: true,
  reporter: "list",
});
