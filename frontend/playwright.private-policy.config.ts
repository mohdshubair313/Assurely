import { defineConfig } from "@playwright/test";
import { createHash } from "node:crypto";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "private-policy.spec.ts",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  outputDir: "../artifacts/private-policy-browser-results",
  reporter: [["list"], ["junit", { outputFile: "../artifacts/private-policy-browser.xml" }]],
  use: { baseURL: "http://127.0.0.1:3097", headless: true, trace: "retain-on-failure", actionTimeout: 15_000 },
  webServer: [
    { command: "venv\\Scripts\\python.exe -m tests.private_policy_browser_server", cwd: "../backend",
      env: { ASSURELY_PRIVATE_POLICY_BROWSER_TEST: "1" }, url: "http://127.0.0.1:8097/health", timeout: 60_000 },
    { command: "npm run dev -- --port 3097 --hostname 127.0.0.1",
      env: { NEXT_PUBLIC_AUTH_PROVIDER: "legacy_oidc", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "",
        CLERK_SECRET_KEY: "", APP_ORIGIN: "http://127.0.0.1:3097", BACKEND_URL: "http://127.0.0.1:8097",
        SESSION_SECRET: createHash("sha256").update("assurely-private-policy-browser-only").digest("base64") },
      url: "http://127.0.0.1:3097", timeout: 120_000 },
  ],
});
