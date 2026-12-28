import { test, expect, type BrowserContext } from "@playwright/test";
import { createCipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const CASE = "12345678-1234-4234-8234-1234567890ab";
async function signIn(context: BrowserContext, role: string) {
  const data = JSON.parse(readFileSync(path.resolve("../artifacts/private-policy-browser.json"), "utf8"));
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(data.session_secret, "base64"), iv);
  cipher.setAAD(Buffer.from("assurely-session-v1"));
  const sealed = Buffer.concat([cipher.update(JSON.stringify({ token: data.tokens[role], exp: Date.now() / 1000 + 3600 })), cipher.final()]);
  await context.addCookies([{ name: "assurely_session", value: Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64url"), url: "http://127.0.0.1:3097", httpOnly: true, sameSite: "Lax" }]);
}

test("fresh workspace, hash navigation, narrow chips and account draft isolation", async ({ page, context }) => {
  await signIn(context, "owner");
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/workspace");
  await expect(page.getByLabel("Name this policy")).toBeVisible();
  await expect(page.getByRole("tab", { name: /Read my policy/ })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => page.evaluate(() =>
    Object.entries(sessionStorage).find(([key, value]) =>
      key.startsWith("assurely:active-case-id:") && Boolean(value)
    )?.[1] ?? ""
  )).toMatch(/^[a-f0-9-]{36}$/);
  const firstCase = "#" + await page.evaluate(() =>
    Object.entries(sessionStorage).find(([key, value]) =>
      key.startsWith("assurely:active-case-id:") && Boolean(value)
    )?.[1] ?? ""
  );
  expect(firstCase).toMatch(/^#[a-f0-9-]{36}$/);
  await page.evaluate(() => { location.hash = "ask"; });
  await expect(page.getByRole("tab", { name: /Ask a question/ })).toHaveAttribute("aria-selected", "true");
  const chips = page.getByLabel("Example questions").locator('[data-slot="chip"]');
  await expect(chips).toHaveCount(3);
  for (const chip of await chips.all()) {
    expect(await chip.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    expect(await chip.locator('[data-slot="chip-action"]').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  }
  await chips.first().click();
  await page.evaluate(() => { location.hash = "voice"; });
  await expect(page.getByRole("tab", { name: /Talk to Sanjay/ })).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(page.getByRole("tab", { name: /Ask a question/ })).toHaveAttribute("aria-selected", "true");
  await page.goto(`/workspace${firstCase}`);
  await expect(page.getByRole("tab", { name: /Ask a question/ })).toHaveAttribute("aria-selected", "true");
  await chips.first().click();
  await signIn(context, "other");
  await page.reload();
  await expect(page.getByLabel("Name this policy")).toBeVisible();
  expect(new URL(page.url()).hash).not.toBe(firstCase);
  await page.getByRole("tab", { name: /Ask a question/ }).click();
  await expect(page.getByLabel("Example questions").locator('[aria-pressed="true"]')).toHaveCount(0);
});

test("review receipt auto-load distinguishes saved, unknown and absent", async ({ page, context }) => {
  await signIn(context, "owner");
  let mode: "pending" | "error" | "absent" = "pending";
  let release: () => void = () => {};
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/backend/sessions/**/report-status", route => route.fulfill({ json: { turn_id: CASE, report_digest: "a".repeat(64), status: "complete", delivery_hold: true } }));
  await page.route("**/api/backend/sessions/**/human-review", async route => {
    await wait;
    if (mode === "error") return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { request: mode === "absent" ? null : {
      request_id: CASE, session_id: CASE, status: "pending", requested_at: "2026-12-20T10:00:00Z", delivery_hold: true, human_connected: false, notification_dispatched: false,
    } } });
  });
  await page.goto(`/handoff#${CASE}`);
  await expect(page.getByText(/Checking the saved review request/)).toBeVisible();
  release();
  await expect(page.getByText("Saved; waiting for assignment")).toBeVisible();
  mode = "error";
  await page.getByRole("button", { name: "Refresh review request", exact: true }).click();
  await expect(page.getByText("The saved review request could not be confirmed. Refresh before creating another request.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request a fresh human review", exact: true })).toBeDisabled();
  await expect(page.getByText("No customer review request is recorded for this case.")).toHaveCount(0);
  mode = "absent";
  await page.getByRole("button", { name: "Refresh review request", exact: true }).click();
  await expect(page.getByText("No customer review request is recorded for this case.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save human review request", exact: true })).toBeEnabled();
});


test("empty cases never request a review receipt or expose a write", async ({ page, context }) => {
  await signIn(context, "owner");
  let receiptReads = 0;
  await page.route("**/api/backend/sessions/**/report-status", route => route.fulfill({ status: 404, json: {} }));
  await page.route("**/api/backend/sessions/**/human-review", route => {
    receiptReads++;
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto(`/comparison#${CASE}`);
  await expect(page.getByText(/No turn recorded for this case yet/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save human review request", exact: true })).toHaveCount(0);
  await expect(page.getByText(/saved review request could not be confirmed/)).toHaveCount(0);
  expect(receiptReads).toBe(0);
});

test("workspace has one keyboard-accessible mode selector", async ({ page, context }) => {
  await signIn(context, "owner");
  await page.goto("/workspace");
  await expect(page.getByRole("tablist", { name: "What would you like to do?" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "My policies", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Talk to Sanjay", exact: true })).toHaveCount(0);
  const policyTab = page.getByRole("tab", { name: /Read my policy/ });
  await policyTab.focus();
  await policyTab.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /Ask a question/ })).toHaveAttribute("aria-selected", "true");
});

test("workspace controls give feedback and keep the active case across modes", async ({ page, context }) => {
  await signIn(context, "owner");
  await page.route("**/api/backend/sessions/**/report-status", route => route.fulfill({ status: 404, json: {} }));
  await page.goto("/workspace#ask");
  const ask = page.getByRole("tab", { name: /Ask a question/ });
  const voice = page.getByRole("tab", { name: /Talk to Sanjay/ });
  const policy = page.getByRole("tab", { name: /Read my policy/ });
  await expect(ask).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("Example questions").locator('[data-slot="chip"]').first().click();
  await expect(page.getByLabel("Your question")).toHaveValue(/room-rent/);
  await page.getByRole("button", { name: "Refresh case status" }).click();
  await expect(page.getByText(/No turn is available for this case/)).toBeVisible();
  await page.getByText("Case and account", { exact: true }).click();
  await page.getByRole("button", { name: "Resume case" }).click();
  await page.getByLabel("Paste saved case ID or workspace link").fill("invalid");
  await page.getByRole("button", { name: "Open case" }).click();
  await expect(page.getByText(/Enter a valid 36-character case ID/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "New case", exact: true }).click();
  await expect(page.getByLabel("Your question")).toHaveValue("");
  await voice.click();
  await page.getByRole("button", { name: "Pre-flight & case link" }).click();
  await expect(page.getByText("Before audio connects")).toBeVisible();
  await page.getByRole("button", { name: "Hide prep checklist" }).press("Escape");
  await expect(page.getByRole("button", { name: "Pre-flight & case link" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Open Sanjay voice guide" })).toHaveAttribute("href", /\/voice-development#[a-f0-9-]{36}/);
  await policy.click();
  await expect(page.getByRole("button", { name: "Create private policy" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Load my policies", exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Privacy and document retention" }).click();
  await expect(page.getByText(/Files are not added to shared policy knowledge/)).toBeVisible();
  await ask.click();
  await expect(ask).toHaveAttribute("aria-selected", "true");
});

test("asking requires consent and a failed request remains recoverable", async ({ page, context }) => {
  await signIn(context, "other");
  let submitted = 0;
  await page.route("**/api/backend/message", route => {
    submitted++;
    return route.fulfill({ status: 503, json: { detail: "Unavailable" } });
  });
  await page.goto("/workspace#ask");
  await page.getByLabel("Your question").fill("How do waiting periods work?");
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByText(/Allow processing for your questions before sending/)).toBeVisible();
  expect(submitted).toBe(0);
  await page.getByRole("button", { name: "Allow processing for my questions" }).click();
  await expect(page.getByRole("button", { name: "Confirm permission again" })).toBeVisible();
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByText(/service is unavailable/i)).toBeVisible();
  expect(submitted).toBe(1);
  await expect(page.getByLabel("Your question")).toHaveValue("How do waiting periods work?");
});

test("case ID remains copyable when clipboard access is denied", async ({ page, context }) => {
  await signIn(context, "owner");
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => { throw new Error("Permission denied"); } },
    });
  });
  await page.goto("/workspace");
  await page.getByText("Case and account", { exact: true }).click();
  await page.getByRole("button", { name: "Copy full case ID" }).click();
  await expect(page.getByLabel("Copy this case ID manually")).toHaveValue(/^[a-f0-9-]{36}$/);
});

test("workspace resource links open their intended pages", async ({ page, context }) => {
  await signIn(context, "owner");
  for (const [label, path] of [
    ["Review status", "/handoff"],
    ["Advisor gate (reviewers)", "/advisor"],
    ["Clause guides", "/guides"],
    ["Cost explorer", "/explore"],
    ["Plans & billing", "/billing"],
  ]) {
    await page.goto("/workspace");
    const sidebar = page.getByRole("complementary", { name: "Case tools and resources" });
    await sidebar.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}(?:#.*)?$`));
    await expect(page.locator("main")).toBeVisible();
  }
});

test("case activity and valid resume show the selected case", async ({ page, context }) => {
  await signIn(context, "owner");
  await page.route("**/api/backend/session/**", async route => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    return route.fulfill({ json: { session_id: id, status: "active", messages: [], citations: [] } });
  });
  await page.goto("/workspace#ask");
  await page.getByText("Case and account", { exact: true }).click();
  await page.getByRole("button", { name: "Resume case" }).click();
  await page.getByLabel("Paste saved case ID or workspace link").fill(CASE);
  await page.getByRole("button", { name: "Open case" }).click();
  await expect(page).toHaveURL(new RegExp(`#${CASE}$`));
  await page.getByRole("button", { name: "Check case activity" }).click();
  await expect(page.getByText(/Case activity: active/)).toBeVisible();
});
