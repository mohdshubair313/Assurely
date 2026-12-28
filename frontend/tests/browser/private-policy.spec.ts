import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { createCipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

function fixture() {
  return JSON.parse(readFileSync(path.resolve("../artifacts/private-policy-browser.json"), "utf8"));
}

async function signIn(context: BrowserContext, role: string) {
  const data = fixture(), iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(data.session_secret, "base64"), iv);
  cipher.setAAD(Buffer.from("assurely-session-v1"));
  const sealed = Buffer.concat([cipher.update(JSON.stringify({ token: data.tokens[role], exp: Date.now() / 1000 + 3600 })), cipher.final()]);
  await context.addCookies([{ name: "assurely_session", value: Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64url"),
    url: "http://127.0.0.1:3097", httpOnly: true, sameSite: "Lax" }]);
}

async function choose(page: Page, label: string, option: string) {
  await page.getByRole("button", { name: new RegExp(label) }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function addFile(page: Page, kind: string, filename: string) {
  await choose(page, "Document type", kind);
  await page.getByLabel("Choose a policy PDF").setInputFiles(path.join(fixture().fixtures, filename));
  await page.getByRole("button", { name: "Upload and process PDF", exact: true }).click();
  await expect(page.getByRole("list", { name: "Private policy documents" })).toContainText(filename);
}

test("life documents require separate purpose and independently reviewed dated sources", async ({ page, context, browser }) => {
  await signIn(context, "owner");
  await page.goto("/workspace");
  await choose(page, "Insurance type", "Life insurance");
  await page.getByLabel("Product UIN", { exact: true }).fill("SYNTHETIC-UIN");
  await page.getByLabel("Wording version", { exact: true }).fill("fixture-v1");
  await page.getByLabel("Issued policy option", { exact: true }).fill("synthetic-option");
  await page.getByLabel("Name this policy").fill("Synthetic life browser case");
  await page.getByLabel("I allow processing and private storage of these policy documents").check();
  await page.getByRole("button", { name: "Create private policy", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Synthetic life browser case" })).toBeVisible();
  await addFile(page, "Policy wording", "synthetic-life-wording.pdf");
  await addFile(page, "Personal schedule", "synthetic-life-schedule.pdf");
  await page.getByLabel("Member name", { exact: true }).fill("Synthetic life member");
  await page.getByRole("button", { name: "Add covered member", exact: true }).click();
  await page.getByLabel("Your policy question").fill("Explain my life policy benefits");
  await page.getByRole("button", { name: "Ask about selected policy" }).click();
  const answer = page.getByTestId("private-answer").last();
  await expect(answer).toContainText("review");
  await expect(page.getByRole("heading", { name: "Understand your policy, one topic at a time" })).toHaveCount(0);
  const policies = await (await context.request.get("/api/backend/customer-policies")).json();
  const policy = policies.policies.find((item: { name: string }) => item.name === "Synthetic life browser case");
  expect(policy.product_kind).toBe("life");
  const history = await (await context.request.get(`/api/backend/customer-policies/${policy.id}/questions`)).json();
  const held = history.answers[0];
  const reviewer = await browser.newContext({ baseURL: "http://127.0.0.1:3097" });
  await signIn(reviewer, "reviewer");
  const origin = { Origin: "http://127.0.0.1:3097" };
  const claim = await reviewer.request.post(`/api/backend/customer-policy-reviews/${held.review_reference}/claim`, { headers: origin, data: {} });
  expect(claim.status()).toBe(200);
  const details = await claim.json();
  const quote = "The selected death benefit is stated in the personal schedule.";
  const wording = policy.documents.find((item: { kind: string }) => item.kind === "wording");
  const decision = await reviewer.request.post(`/api/backend/customer-policy-reviews/${details.id}/decision`, { headers: origin, data: {
    request_key: crypto.randomUUID(), revision: details.revision, action: "approve",
    reason: "Independent review of explicitly synthetic browser evidence", expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    life_rules: { ...details.proposed_life_rules, unresolved: [], rules: [{ topic: "benefits", explanation: quote,
      references: [{ document_id: wording.id, pdf_page: 1, clause: "Synthetic benefit", quote }] }] },
  } });
  expect(decision.status()).toBe(200);
  await answer.getByRole("button", { name: "Refresh this answer" }).click();
  await expect(answer).toContainText(quote);
  await expect(answer).toContainText("Last verified");
  expect((await context.request.get(`/api/backend/customer-policies/${policy.id}/documents/${wording.id}/file`)).status()).toBe(200);
  await reviewer.close();
});

test("workspace uploads, missing date, same-question continuation and private page citation", async ({ page, context, browser }) => {
  await signIn(context, "owner");
  await page.goto("/workspace");
  await page.getByLabel("Name this policy").fill("Synthetic waiting-period policy");
  await page.getByLabel("I allow processing and private storage of these policy documents").check();
  await page.getByRole("button", { name: "Create private policy", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Synthetic waiting-period policy" })).toBeVisible();
  await addFile(page, "Policy wording", "synthetic-wording.pdf");
  await addFile(page, "Personal schedule", "synthetic-schedule.pdf");
  await page.getByLabel("Member name", { exact: true }).fill("Synthetic member");
  await page.getByRole("button", { name: "Add covered member", exact: true }).click();
  const learning = page.getByRole("region", { name: "Understand your policy, one topic at a time" });
  await learning.getByText("Explore topics and saved progress", { exact: true }).click();
  const waitingTopic = learning.getByRole("listitem").filter({ hasText: "Waiting periods" });
  await expect(waitingTopic.getByRole("button", { name: "I understand", exact: true })).toBeDisabled();
  await waitingTopic.getByRole("button", { name: "Revisit later", exact: true }).click();
  await learning.getByRole("button", { name: "Refresh checklist", exact: true }).click();
  await expect(waitingTopic).toContainText("Revisit later");
  await page.getByLabel("Your policy question", { exact: true }).fill("When does my waiting period end?");
  await page.getByRole("button", { name: "Ask about selected policy", exact: true }).click();
  const answer = page.getByTestId("private-answer");
  await expect(answer).toContainText("More details needed");
  const policies = await (await context.request.get("/api/backend/customer-policies")).json();
  const policy = policies.policies.find((item: { name: string }) => item.name === "Synthetic waiting-period policy");
  const history = await (await context.request.get(`/api/backend/customer-policies/${policy.id}/questions`)).json();
  const held = history.answers[0];
  const reviewer = await browser.newContext({ baseURL: "http://127.0.0.1:3097" });
  await signIn(reviewer, "reviewer");
  const origin = { Origin: "http://127.0.0.1:3097" };
  const claimed = await reviewer.request.post(`/api/backend/customer-policy-reviews/${held.review_reference}/claim`, { data: {}, headers: origin });
  expect(claimed.status()).toBe(200);
  const review = await claimed.json();
  const decision = await reviewer.request.post(`/api/backend/customer-policy-reviews/${review.id}/decision`, { headers: origin, data: {
    request_key: crypto.randomUUID(), revision: review.revision, action: "approve",
    reason: "Reviewed clearly labelled synthetic fixture", rules: { ...review.proposed_rules, document_match_confirmed: true },
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  } });
  expect(decision.status()).toBe(200);
  await answer.getByLabel("What is this member's initial coverage start date for this policy?").fill("2025-01-31");
  await answer.getByRole("button", { name: "Continue this question" }).click();
  await expect(answer).toContainText("2027-01-31");
  await expect(answer).toContainText("Last verified");
  await expect(page.getByTestId("private-answer")).toHaveCount(1);
  await answer.getByText(/Policy page 1/).click();
  const link = answer.getByRole("link", { name: /Open Extracted candidate on page 1/ });
  const href = await link.getAttribute("href");
  expect(href).toContain(`/customer-policies/${policy.id}/documents/`);
  expect(href).toMatch(/\/file#page=1$/);
  expect((await context.request.get(href!)).headers()["content-type"]).toContain("application/pdf");
  const other = await browser.newContext({ baseURL: "http://127.0.0.1:3097" });
  await signIn(other, "other");
  expect((await other.request.post("/api/backend/consent", { headers: origin, data: {
    scope: "process_comparison", action: "grant", purpose_version: "2026-11-04",
  } })).status()).toBe(200);
  expect((await other.request.get(href!)).status()).toBe(404);
  expect((await other.request.get(`/api/backend/customer-policies/${policy.id}/questions/${held.turn_id}`)).status()).toBe(404);
  expect((await other.request.post(`/api/backend/customer-policies/${policy.id}/questions`, { headers: origin,
    data: { request_key: crypto.randomUUID(), member_id: held.member_id, question: "Waiting period?" },
  })).status()).toBe(404);
  await other.close();
  await page.getByLabel("Name this policy").fill("Synthetic different waiting period");
  await page.getByRole("button", { name: "Create private policy", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Synthetic different waiting period" })).toBeVisible();
  await addFile(page, "Policy wording", "synthetic-wording-36.pdf");
  await addFile(page, "Personal schedule", "synthetic-schedule.pdf");
  await page.getByLabel("Member name", { exact: true }).fill("Second policy member");
  await page.getByLabel("Member coverage start date (optional)").fill("2025-01-31");
  await page.getByRole("button", { name: "Add covered member", exact: true }).click();
  await page.getByLabel("Your policy question", { exact: true }).fill("When does my waiting period end?");
  await page.getByRole("button", { name: "Ask about selected policy", exact: true }).click();
  await expect(page.getByTestId("private-answer")).toContainText("Review required");
  const updated = await (await context.request.get("/api/backend/customer-policies")).json();
  const secondPolicy = updated.policies.find((item: { name: string }) => item.name === "Synthetic different waiting period");
  const secondHistory = await (await context.request.get(`/api/backend/customer-policies/${secondPolicy.id}/questions`)).json();
  const secondReview = await (await reviewer.request.post(`/api/backend/customer-policy-reviews/${secondHistory.answers[0].review_reference}/claim`, { data: {}, headers: origin })).json();
  expect((await reviewer.request.post(`/api/backend/customer-policy-reviews/${secondReview.id}/decision`, { headers: origin, data: {
    request_key: crypto.randomUUID(), revision: secondReview.revision, action: "approve", reason: "Reviewed second synthetic fixture",
    rules: { ...secondReview.proposed_rules, document_match_confirmed: true }, expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  } })).status()).toBe(200);
  await page.getByTestId("private-answer").getByRole("button", { name: "Refresh this answer" }).click();
  await expect(page.getByTestId("private-answer")).toContainText("2028-01-31");
  await page.getByTestId("private-answer").getByText(/Policy page 1/).click();
  await expect(page.getByTestId("private-answer").getByRole("link", { name: /Open Extracted candidate/ })).toHaveAttribute("href", new RegExp(`/customer-policies/${secondPolicy.id}/documents/`));
  await choose(page, "Selected private policy", "Synthetic waiting-period policy");
  await expect(page.getByTestId("private-answer")).toHaveCount(0);
  await page.getByRole("button", { name: "Load this conversation" }).click();
  await expect(page.getByTestId("private-answer")).toContainText("2027-01-31");
  await expect(page.getByTestId("private-answer")).not.toContainText("2028-01-31");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.getByTestId("private-answer")).not.toContainText("2027-01-31");
  expect((await reviewer.request.post(`/api/backend/customer-policy-reviews/${review.id}/decision`, { headers: origin, data: {
    request_key: crypto.randomUUID(), revision: review.revision, action: "revoke", reason: "Synthetic revocation check",
  } })).status()).toBe(200);
  await page.getByTestId("private-answer").getByRole("button", { name: "Refresh this answer" }).click();
  await expect(page.getByTestId("private-answer")).toContainText("Review required");
  await expect(page.getByTestId("private-answer")).not.toContainText("2027-01-31");
  await reviewer.close();
});

test("workspace expense asks for complete history, itemised bill and room details", async ({ page, context, browser }) => {
  await signIn(context, "owner");
  await page.goto("/workspace");
  await page.getByLabel("Name this policy").fill("Synthetic expense policy");
  await page.getByLabel("I allow processing and private storage of these policy documents").check();
  await page.getByRole("button", { name: "Create private policy", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Synthetic expense policy" })).toBeVisible();
  await addFile(page, "Policy wording", "synthetic-expense-wording.pdf");
  await addFile(page, "Personal schedule", "synthetic-expense-schedule.pdf");
  await page.getByLabel("Member name", { exact: true }).fill("Expense member");
  await page.getByRole("button", { name: "Add covered member", exact: true }).click();
  await page.getByLabel("Member name", { exact: true }).fill("Other family member");
  await page.getByRole("button", { name: "Add covered member", exact: true }).click();
  await page.getByLabel("Your policy question", { exact: true }).fill("How much might I pay for this bill?");
  await page.getByRole("button", { name: "Ask about selected policy", exact: true }).click();
  const answer = page.getByTestId("private-answer");
  await expect(answer).toContainText("Review required");
  const policies = await (await context.request.get("/api/backend/customer-policies")).json();
  const policy = policies.policies.find((item: { name: string }) => item.name === "Synthetic expense policy");
  const history = await (await context.request.get(`/api/backend/customer-policies/${policy.id}/questions`)).json();
  const reviewer = await browser.newContext({ baseURL: "http://127.0.0.1:3097" });
  await signIn(reviewer, "reviewer");
  const headers = { Origin: "http://127.0.0.1:3097" };
  const details = await (await reviewer.request.post(`/api/backend/customer-policy-reviews/${history.answers[0].review_reference}/claim`, { data: {}, headers })).json();
  const refs = details.documents.map((document: { id: string; pages_text: string[] }) => ({ document_id: document.id, pdf_page: 1, clause: "Synthetic expense clause", quote: document.pages_text[0].trim() }));
  const schedule = refs.find((ref: { document_id: string }) => details.documents.find((document: { id: string; kind: string }) => document.id === ref.document_id)?.kind === "schedule");
  expect((await reviewer.request.post(`/api/backend/customer-policy-reviews/${details.id}/decision`, { headers, data: {
    request_key: crypto.randomUUID(), revision: details.revision, action: "approve", reason: "Reviewed synthetic expense fixture only",
    expires_at: new Date(Date.now() + 86_400_000).toISOString(), rules: {
      document_match_confirmed: true,
      expense: { member_ids: [policy.members[0].id], eligibility_scope: "Synthetic specified hospital charges for this member",
        eligible_categories: ["room", "surgery", "medicines"], excluded_categories: ["nonmedical"], copay_basis_points: 1000,
        deductible_paise: 1000000, deductible_basis: "per_claim", room_cap_per_day_paise: 500000, proportionate_categories: ["surgery"],
        order: "eligibility_room_deductible_copay", rounding: "nearest_paise_half_up", references: refs },
      cover: { sum_insured_paise: 50000000, basis: "family_floater", policy_year_start: "2026-01-01", policy_year_end: "2026-12-31",
        aggregate_deductible_paise: 0, aggregate_basis: "shared",
        member_ids: [policy.members[0].id], references: [schedule] },
    },
  } })).status()).toBe(200);
  await answer.getByRole("button", { name: "Refresh this answer" }).click();
  await expect(answer).toContainText("Previous claims for this policy year");
  await answer.getByLabel("I confirm this is the complete previous claim history, including zero claims if no rows were added").check();
  await answer.getByRole("button", { name: "Continue this question" }).click();
  await answer.getByLabel("Current bill reference").fill("browser-current-1");
  for (const [category, amount] of [["room", "20000"], ["surgery", "100000"], ["medicines", "20000"], ["nonmedical", "10000"]]) {
    await answer.getByLabel(`${category} amount (INR)`, { exact: true }).fill(amount);
  }
  await answer.getByRole("button", { name: "Continue this question" }).click();
  await answer.getByLabel("Number of room days").fill("2");
  await answer.getByLabel("Actual room rate per day (INR)").fill("10000");
  await answer.getByRole("button", { name: "Continue this question" }).click();
  await expect(answer).toContainText("INR 87,000.00");
  await expect(answer).toContainText("Illustrative customer expense (paise): 8700000");
  await expect(answer).toContainText("Last verified");
  await expect(page.getByTestId("private-answer")).toHaveCount(1);
  await choose(page, "Selected family member", "Other family member");
  await expect(page.getByTestId("private-answer")).toHaveCount(0);
  await page.getByRole("button", { name: "Load this conversation" }).click();
  await expect(page.getByTestId("private-answer")).toHaveCount(0);
  await reviewer.close();
});

test("workspace reports unreadable PDFs, retry and missing schedule guidance", async ({ page, context }) => {
  await signIn(context, "owner"); await page.goto("/workspace");
  await page.getByLabel("Name this policy").fill("Synthetic failed PDF recovery");
  await page.getByLabel("I allow processing and private storage of these policy documents").check();
  await page.getByRole("button", { name: "Create private policy", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Synthetic failed PDF recovery" })).toBeVisible();
  await addFile(page, "Policy wording", "synthetic-unreadable.pdf");
  const documents = page.getByRole("list", { name: "Private policy documents" });
  await expect(documents).toContainText("Needs attention");
  await expect(documents).toContainText("searchable PDF");
  await documents.getByRole("button", { name: "Retry processing" }).click();
  await expect(documents).toContainText("Needs attention");
  await documents.getByRole("button", { name: "Remove file" }).click();
  await documents.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("synthetic-unreadable.pdf", { exact: true })).toBeVisible();
  await documents.getByRole("button", { name: "Remove file" }).click();
  await documents.getByRole("button", { name: "Confirm remove" }).click();
  await expect(page.getByText("synthetic-unreadable.pdf", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/upload a searchable copy of the policy wording/i)).toBeVisible();
  await addFile(page, "Policy wording", "synthetic-wording.pdf");
  await expect(page.getByText(/upload your personal policy schedule/)).toBeVisible();
});

test("CIS conflict stays held until an independent reviewer records a sourced resolution", async ({ page, context, browser }) => {
  await signIn(context, "owner"); await page.goto("/workspace");
  await page.getByLabel("Name this policy").fill("Synthetic CIS conflict");
  await page.getByLabel("I allow processing and private storage of these policy documents").check();
  await page.getByRole("button", { name: "Create private policy", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Synthetic CIS conflict" })).toBeVisible();
  await addFile(page, "Policy wording", "synthetic-wording.pdf");
  await addFile(page, "Personal schedule", "synthetic-schedule-24.pdf");
  await addFile(page, "Customer Information Sheet (optional)", "synthetic-cis.pdf");
  await page.getByLabel("Member name", { exact: true }).fill("CIS member");
  await page.getByRole("button", { name: "Add covered member", exact: true }).click();
  await page.getByLabel("Your policy question", { exact: true }).fill("Cross-check my CIS");
  await page.getByRole("button", { name: "Ask about selected policy", exact: true }).click();
  const answer = page.getByTestId("private-answer");
  await expect(answer).toContainText("Review required");
  const policies = await (await context.request.get("/api/backend/customer-policies")).json();
  const policy = policies.policies.find((item: { name: string }) => item.name === "Synthetic CIS conflict");
  const history = await (await context.request.get(`/api/backend/customer-policies/${policy.id}/questions`)).json();
  const reference = history.answers[0].review_reference;
  const reviewer = await browser.newContext({ baseURL: "http://127.0.0.1:3097" });
  await signIn(reviewer, "reviewer");
  const reviewPage = await reviewer.newPage(); await reviewPage.goto("/advisor");
  const [queueResponse] = await Promise.all([
    reviewPage.waitForResponse(response => response.url().endsWith("/customer-policy-reviews") && response.request().method() === "GET"),
    reviewPage.getByRole("button", { name: "Load private evidence queue" }).click(),
  ]);
  expect(queueResponse.status()).toBe(200);
  expect((await queueResponse.json()).reviews.map((item: { id: string }) => item.id)).toContain(reference);
  await reviewPage.getByRole("listitem").filter({ hasText: reference }).getByRole("button", { name: "Claim and inspect evidence" }).click();
  const draft = JSON.parse(await reviewPage.getByLabel("Source-checked rules JSON").inputValue());
  const approve = async (rules: unknown) => {
    await reviewPage.getByLabel("Source-checked rules JSON").fill(JSON.stringify(rules));
    await reviewPage.getByLabel("Private evidence review reason", { exact: true }).fill("Synthetic document-set review only");
    await reviewPage.getByLabel("Approval expiry", { exact: true }).fill(new Date(Date.now() + 86_400_000).toISOString().slice(0, 16));
    await reviewPage.getByLabel("I checked product identity, wording version, schedule, selected members, CIS and applicable endorsements").check();
    const [receipt] = await Promise.all([
      reviewPage.waitForResponse(response => response.url().endsWith(`/customer-policy-reviews/${reference}/decision`) && response.request().method() === "POST"),
      reviewPage.getByRole("button", { name: "Approve checked policy facts" }).click(),
    ]);
    expect(receipt.status()).toBe(200);
    await expect(reviewPage.getByText("Review decision recorded: approved.", { exact: true })).toBeVisible();
  };
  await approve(draft);
  await answer.getByRole("button", { name: "Refresh this answer" }).click();
  await expect(answer).toContainText("material conflict");
  await expect(answer.getByRole("region", { name: "Evidence awaiting review" })).toBeVisible();
  await expect(answer).toContainText("Last verified");
  await expect(answer).not.toContainText("CIS cross-check, base PED wait:");
  await reviewPage.getByRole("button", { name: "Load private evidence queue" }).click();
  await reviewPage.getByRole("listitem").filter({ hasText: reference }).getByRole("button", { name: "Claim and inspect evidence" }).click();
  const resolved = { ...draft, waits: draft.waits.filter((rule: { period: { count: number } }) => rule.period.count === 24),
    fact_resolutions: [{ name: "base_ped_wait", value: "24 calendar_months", reason: "Applicable synthetic schedule confirms 24; the supplied CIS version differs.",
      references: draft.document_facts.map((fact: { reference: unknown }) => fact.reference) }] };
  await approve(resolved);
  await answer.getByRole("button", { name: "Refresh this answer" }).click();
  await expect(answer).toContainText("reviewed resolution selects 24 calendar_months");
  await expect(answer).toContainText("CIS cross-check");
  await expect(page.getByTestId("private-answer")).toHaveCount(1);
  await reviewer.close();
});
