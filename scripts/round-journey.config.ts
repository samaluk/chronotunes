import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  projects: [
    {
      name: "multiplayer",
      testMatch: [
        "round-journey.ts",
        "round-actions.ts",
        "room-actions.ts",
        "entry-journey.ts",
        "seat-recovery.ts",
        "departure-journey.ts",
        "guest-recovery.ts",
      ],
    },
    { name: "recovery", testMatch: "host-recovery.ts", fullyParallel: true },
  ],
  forbidOnly: true,
  reporter: "list",
});
