import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "explorer.spec.ts",
  use: { baseURL: "http://localhost:3098", headless: true },
  webServer: {
    command: "npm run dev -- --hostname localhost --port 3098",
    url: "http://localhost:3098/explore",
    timeout: 120000,
    reuseExistingServer: false,
  },
});
