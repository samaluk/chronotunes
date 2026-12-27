import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "round-journey.ts",
  forbidOnly: true,
  reporter: "list",
});
