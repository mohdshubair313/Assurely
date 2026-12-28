import { expect, test } from "@playwright/test";

test("fictional calculations, validation and reset", async ({ page }) => {
  await page.goto("/explore");
  await expect(page.getByRole("heading", { name: "Explore claim-time costs" })).toBeVisible();
  await expect(page.getByText("₹1,17,500", { exact: true })).toBeVisible();
  await page.getByLabel("Non-payable amount (₹)", { exact: true }).fill("600000");
  await expect(page.getByText(/Enter valid amounts. Non-payables cannot exceed/)).toBeVisible();
  await page.getByRole("button", { name: "Reset example" }).click();
  await expect(page.getByText("₹1,17,500", { exact: true })).toBeVisible();
  await page.getByLabel("Co-payment (%)", { exact: true }).fill("100");
  await expect(page.getByText("₹5,00,000", { exact: true }).first()).toBeVisible();
});

test("device consent, history, comparison and checklist", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/explore");
  const save = page.getByRole("button", { name: "Save fictional scenario" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Allow saving fictional scenarios on this device").check();
  await page.getByLabel("Optional fictional label").fill("Example test");
  await page.getByLabel("Example B annual premium (₹)").fill("31000");
  await save.click();
  await expect(page.getByText("Fictional scenarios saved on this device.")).toBeVisible();
  await page.getByLabel("Hospital bill (₹)").fill("600000");
  await page.getByLabel("Example B annual premium (₹)").fill("1");
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByLabel("Hospital bill (₹)")).toHaveValue("500000");
  await expect(page.getByLabel("Example B annual premium (₹)")).toHaveValue("31000");
  await expect(page.getByText("Example test", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Delete device history" }).click();
  await expect(page.getByText("Saved scenarios removed from this device.")).toBeVisible();
  await page.getByRole("button", { name: "Claim", exact: true }).click();
  await page.getByLabel("Collect the policy schedule and relevant wording.").check();
  await expect(page.getByLabel("Collect the policy schedule and relevant wording.")).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("cost boundaries, invalid comparison and individual history removal", async ({ page }) => {
  await page.goto("/explore");
  await page.getByLabel("Remaining cover (₹)", { exact: true }).fill("100000");
  await expect(page.getByText("₹1,00,000", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("₹4,00,000", { exact: true })).toBeVisible();
  await page.getByLabel("Co-payment (%)", { exact: true }).fill("101");
  await expect(page.getByText(/Enter valid amounts. Non-payables cannot exceed/)).toBeVisible();
  await page.getByRole("button", { name: "Reset example" }).click();
  await page.getByLabel("Allow saving fictional scenarios on this device").check();
  await page.getByLabel("Example B annual premium (₹)").fill("-1");
  await expect(page.getByRole("button", { name: "Save fictional scenario" })).toBeDisabled();
  await page.getByLabel("Example B annual premium (₹)").fill("24000");
  await page.getByRole("button", { name: "Save fictional scenario" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("Scenario removed from this device.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove", exact: true })).toHaveCount(0);
});

test("matrix uses each example's own assumptions for each bill", async ({ page }) => {
  await page.goto("/explore");
  const low = page.getByRole("row", { name: /Low bill/ });
  await expect(low).toContainText("₹95,500");
  await expect(low).toContainText("₹71,750");
  await page.getByLabel("Example B non-payable amount (₹)").fill("150000");
  await expect(low).toContainText("Not modeled");
  await expect(page.getByRole("row", { name: /Bill · ₹10,00,000/ })).toContainText("share");
});

test("reference status and keyboard controls remain available in both themes", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/explore");
    await expect(page.getByText(/Current applicability has not been verified/)).toBeVisible();
    await expect(page.getByRole("link", { name: "IRDAI circulars and notices" })).toHaveAttribute("href", "https://irdai.gov.in/circulars");
    await page.getByRole("button", { name: "Claim", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Collect the policy schedule and relevant wording.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  }
});

test("fictional history moves between browsers only after explicit consent", async ({ page, browser }) => {
  await page.goto("/explore");
  await page.getByLabel("Allow saving fictional scenarios on this device").check();
  await page.getByLabel("Optional fictional label").fill("Portable example");
  await page.getByRole("button", { name: "Save fictional scenario" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup" }).click();
  const download = await downloadPromise;
  const backup = await download.path();
  expect(backup).toBeTruthy();
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const other = await context.newPage();
  await other.goto("/explore");
  await other.getByLabel("Choose a scenario backup").setInputFiles(backup!);
  await expect(other.getByText("Ready to import 1 fictional scenario.")).toBeVisible();
  const importButton = other.getByRole("button", { name: "Import scenarios" });
  await expect(importButton).toBeDisabled();
  await other.getByLabel("Allow saving fictional scenarios on this device").check();
  await importButton.click();
  await expect(other.getByText(/Portable example · Bill/)).toBeVisible();
  await other.getByLabel("Choose a scenario backup").setInputFiles(backup!);
  await importButton.click();
  await expect(other.getByRole("button", { name: "Restore" })).toHaveCount(1);
  await context.close();
});

test("invalid and oversized backups leave device history unchanged", async ({ page }) => {
  await page.goto("/explore");
  await page.getByLabel("Allow saving fictional scenarios on this device").check();
  await page.getByLabel("Optional fictional label").fill("Keep this");
  await page.getByRole("button", { name: "Save fictional scenario" }).click();
  const file = page.getByLabel("Choose a scenario backup");
  await file.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{") });
  await expect(page.getByText("This backup is not valid JSON.")).toBeVisible();
  await file.setInputFiles({ name: "large.json", mimeType: "application/json", buffer: Buffer.alloc(65537, "x") });
  await expect(page.getByText("This backup exceeds the 64 KB limit.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import scenarios" })).toHaveCount(0);
  await expect(page.getByText(/Keep this · Bill/)).toBeVisible();
});
