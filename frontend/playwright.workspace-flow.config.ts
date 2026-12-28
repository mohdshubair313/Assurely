import base from "./playwright.private-policy.config";
import { defineConfig } from "@playwright/test";
export default defineConfig({ ...base, testMatch: "workspace-flow.spec.ts", outputDir: "../artifacts/workspace-flow-browser-results",
  reporter: [["list"], ["junit", { outputFile: "../artifacts/workspace-flow-browser.xml" }]] });
