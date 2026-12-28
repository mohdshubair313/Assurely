import { defineConfig } from "@playwright/test";
import { createHash } from "node:crypto";

// This isolated development server uses a synthetic session and intercepted audio APIs.
const sessionSecret = createHash("sha256").update("assurely-voice-browser-fixture-only").digest("base64");
process.env.NEXT_PUBLIC_AUTH_PROVIDER = "legacy_oidc";
process.env.SESSION_SECRET = sessionSecret;
process.env.PLAYWRIGHT_BASE_URL = "http://127.0.0.1:3097";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "voice-fixtures.spec.ts",
  workers: 1,
  timeout: 90_000,
  use: { baseURL: process.env.PLAYWRIGHT_BASE_URL, headless: true, trace: "retain-on-failure" },
  outputDir: "../artifacts/voice-fixture-browser-results",
  webServer: {
    command: "npm run dev -- --port 3097 --hostname 127.0.0.1",
    env: { NEXT_PUBLIC_AUTH_PROVIDER: "legacy_oidc", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "",
      CLERK_SECRET_KEY: "", SESSION_SECRET: sessionSecret, APP_ORIGIN: "http://127.0.0.1:3097",
      BACKEND_URL: "http://127.0.0.1:8097" },
    url: "http://127.0.0.1:3097", timeout: 120_000, reuseExistingServer: false,
  },
});
