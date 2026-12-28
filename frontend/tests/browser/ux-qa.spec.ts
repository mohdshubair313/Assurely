import { test, expect, type Page } from "@playwright/test";
import { createClerkClient } from "@clerk/backend";
import { createCipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import path from "node:path";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const ARTIFACTS_AFTER_DIR = path.resolve(__dirname, "../../../artifacts/ux-route-after");
const VIEWS_JSONL = path.join(ARTIFACTS_AFTER_DIR, "views.jsonl");

const SAMPLE_CASE_UUID = "11111111-2222-4333-8444-555555555555";
const SAMPLE_TURN_UUID = "22222222-3333-4444-8555-666666666666";
const SAMPLE_DIGEST = "a".repeat(64);
const SAMPLE_PUB_DIGEST = "b".repeat(64);
const MOCK_USER_UUID = "00000000-0000-4000-8000-000000000001";

const PUBLIC_ROUTES = [
  "/",
  "/sign-in",
  "/sign-up",
  "/how-it-works",
  "/guides",
  "/guides/room-rent-deduction",
  "/guides/waiting-periods",
  "/guides/co-payment",
  "/guides/portability",
] as const;

const PRIVATE_ROUTES = [
  "/workspace",
  "/workspace#ask",
  "/workspace#voice",
  "/intake",
  "/comparison",
  "/handoff",
  "/advisor",
  "/voice-demo",
  "/voice-development",
] as const;

const WIDTHS = [1440, 768, 390, 320] as const;
const THEMES = ["light", "dark"] as const;

function readLocalEnv(): Record<string, string> {
  const envPath = path.resolve(__dirname, "../../.env.local");
  if (!existsSync(envPath)) return {};
  const result: Record<string, string> = {};
  for (const rawLine of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
    result[key] = val;
  }
  return result;
}

async function authenticate(page: Page) {
  const localEnv = readLocalEnv();
  const authProvider =
    process.env.NEXT_PUBLIC_AUTH_PROVIDER ??
    localEnv.NEXT_PUBLIC_AUTH_PROVIDER ??
    "clerk";

  if (authProvider === "legacy_oidc") {
    const secret = process.env.SESSION_SECRET ?? localEnv.SESSION_SECRET;
    if (secret) {
      const iv = randomBytes(12);
      const cipher = createCipheriv(
        "aes-256-gcm",
        Buffer.from(secret, "base64"),
        iv
      );
      cipher.setAAD(Buffer.from("assurely-session-v1"));
      const sealed = Buffer.concat([
        cipher.update(
          JSON.stringify({
            token: "synthetic-local-oidc-token",
            exp: Date.now() / 1000 + 3600,
          })
        ),
        cipher.final(),
      ]);
      await page.context().addCookies([
        {
          name: "assurely_session",
          value: Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString(
            "base64url"
          ),
          url: BASE_URL,
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);
    }
    return;
  }

  const secretKey = process.env.CLERK_SECRET_KEY ?? localEnv.CLERK_SECRET_KEY;
  if (!secretKey?.startsWith("sk_test_")) {
    throw new Error(
      "Expected CLERK_SECRET_KEY starting with sk_test_ for ux-qa tests."
    );
  }

  await page.goto(`${BASE_URL}/sign-in`, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  await page.waitForFunction(
    () => Boolean((window as { Clerk?: { loaded?: boolean } }).Clerk?.loaded),
    null,
    { timeout: 25_000 }
  );

  const alreadySignedIn = await page.evaluate(() =>
    Boolean((window as { Clerk?: { user?: unknown } }).Clerk?.user)
  );
  if (alreadySignedIn) return;

  const clerk = createClerkClient({ secretKey });
  let users = await clerk.users.getUserList({
    emailAddress: ["shubair313@gmail.com"],
  });
  if (!users.data.length) {
    users = await clerk.users.getUserList({ limit: 1 });
  }
  if (!users.data.length) {
    throw new Error("No development Clerk user available for ux-qa tests.");
  }

  const ticket = await clerk.signInTokens.createSignInToken({
    userId: users.data[0].id,
    expiresInSeconds: 60,
  });

  const ok = await page.evaluate(async (token) => {
    const clerkClient = (
      window as {
        Clerk?: {
          client: {
            signIn: {
              create: (arg: {
                strategy: string;
                ticket: string;
              }) => Promise<{ createdSessionId: string | null }>;
            };
          };
          setActive: (arg: { session: string }) => Promise<void>;
        };
      }
    ).Clerk;
    if (!clerkClient) return false;
    const res = await clerkClient.client.signIn.create({
      strategy: "ticket",
      ticket: token,
    });
    if (!res.createdSessionId) return false;
    await clerkClient.setActive({ session: res.createdSessionId });
    return true;
  }, ticket.token);

  if (!ok) {
    throw new Error("Clerk ticket sign-in did not produce an active session.");
  }
}

function buildConsentsPayload(grantedScopes: string[] = ["process_comparison"]) {
  const scopes = [
    "process_comparison",
    "process_life_policy",
    "save_profile",
    "receive_updates",
    "voice_demo",
    "voice_microphone",
    "voice_vendor_processing",
    "voice_transcription",
    "voice_summary",
    "voice_report_speech",
  ];
  return {
    purpose_version: "2026-11-04",
    purposes: scopes.map((scope) => ({
      scope,
      granted: grantedScopes.includes(scope),
      description: `Synthetic consent description for ${scope}`,
    })),
  };
}

function buildSampleReport() {
  return {
    sentences: [
      {
        text: "Fictional sample comparison: room-rent wording should be verified against your issued policy schedule.",
        citations: [
          {
            source: "Fictional Policy Wording v1, Section 2.1",
            last_verified: "2026-12-20",
            references: [
              {
                url: "https://example.com/sample-policy.pdf",
                pdf_page: 4,
                clause: "Section 2.1 Room Category",
                quote: "Single private room accommodation is subject to schedule terms.",
              },
            ],
          },
        ],
      },
    ],
  };
}

async function installSafeBackendMocks(page: Page) {
  await page.route("**/api/backend/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;

    if (pathname === "/api/backend/me/consents" && req.method() === "GET") {
      return route.fulfill({ json: buildConsentsPayload(["process_comparison"]) });
    }
    if (pathname === "/api/backend/consent" && req.method() === "POST") {
      const body = JSON.parse(req.postData() ?? "{}") as { scope?: string; action?: string };
      return route.fulfill({
        json: {
          scope: body.scope ?? "process_comparison",
          status: body.action === "revoke" ? "revoked" : "granted",
          user_id: MOCK_USER_UUID,
          timestamp: new Date().toISOString(),
        },
      });
    }
    if (pathname === "/api/backend/customer-policies" && req.method() === "GET") {
      return route.fulfill({ json: { policies: [] } });
    }
    if (pathname === "/api/backend/voice/development/availability" && req.method() === "GET") {
      return route.fulfill({ json: { enabled: true, synthetic: true, billing_enabled: false } });
    }
    if (pathname === "/api/backend/voice/entitlement" && req.method() === "GET") {
      return route.fulfill({
        json: {
          enabled: true,
          provider: "mock",
          plan_code: "prototype",
          minutes_remaining: 5,
          active_sessions: 0,
          concurrency_limit: 1,
          max_call_seconds: 120,
          live_provider_ready: false,
        },
      });
    }
    if (pathname === "/api/backend/voice/active" && req.method() === "GET") {
      return route.fulfill({ json: { session: null } });
    }
    if (pathname.endsWith("/report-status") && req.method() === "GET") {
      return route.fulfill({ status: 404, json: {} });
    }
    if (pathname.endsWith("/human-review") && req.method() === "GET") {
      return route.fulfill({ json: { request: null } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
}

test.describe("M5 Combined UX & Compliance QA", () => {
  test.setTimeout(240_000);

  test("1. 144-view matrix (18 routes x 4 widths x 2 themes): zero overflow, zero clipping, readable typography", async ({
    page,
  }) => {
    mkdirSync(ARTIFACTS_AFTER_DIR, { recursive: true });
    writeFileSync(VIEWS_JSONL, "", "utf8");

    const failures: string[] = [];

    async function inspectRoutes(routes: readonly string[]) {
      for (const route of routes) {
        await page.goto(`${BASE_URL}${route}`, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        await page.waitForSelector("h1", { timeout: 15_000 }).catch(() => {});
        if (route.startsWith("/sign-")) {
          await page
            .locator("input:visible, [aria-label='Account session recovery']")
            .first()
            .waitFor({ timeout: 14_000 })
            .catch(() => {});
        }
        if (route.includes("#ask")) {
          await page
            .waitForFunction(
              () =>
                document
                  .querySelector('[role="tab"][aria-selected="true"]')
                  ?.textContent?.includes("Ask a question"),
              null,
              { timeout: 8_000 }
            )
            .catch(() => {});
        }
        if (route.includes("#voice")) {
          await page
            .waitForFunction(
              () =>
                document
                  .querySelector('[role="tab"][aria-selected="true"]')
                  ?.textContent?.includes("Talk to Sanjay"),
              null,
              { timeout: 8_000 }
            )
            .catch(() => {});
        }

        for (const theme of THEMES) {
          await page.evaluate((t) => {
            document.documentElement.dataset.theme = t;
          }, theme);
          for (const width of WIDTHS) {
            const height = width > 768 ? 900 : 844;
            await page.setViewportSize({ width, height });
            await page.waitForTimeout(140);

            const row = await page.evaluate(() => {
              const doc = document.documentElement;
              const overflow = doc.scrollWidth - window.innerWidth;
              const h = document.querySelector("h1")?.innerText ?? null;
              const selected =
                document
                  .querySelector('[role="tab"][aria-selected="true"]')
                  ?.textContent?.trim() ?? null;

              const clippedItems: string[] = [];

              const isScrollableAncestor = (el: Element): boolean => {
                let cur: Element | null = el.parentElement;
                while (cur && cur !== document.body) {
                  const ox = getComputedStyle(cur).overflowX;
                  if ((ox === "auto" || ox === "scroll") && cur.scrollWidth > cur.clientWidth + 1) {
                    return true;
                  }
                  cur = cur.parentElement;
                }
                return false;
              };

              // Check visible interactive controls & cards against viewport and container clipping
              const interactiveNodes = document.querySelectorAll(
                "button, a, input, textarea, select, .cl-card, .cl-cardBox, .cl-rootBox, .cl-socialButtonsBlockButton, .cl-formButtonPrimary, article, form"
              );
              for (const el of interactiveNodes) {
                const style = getComputedStyle(el);
                if (style.display === "none" || style.visibility === "hidden") continue;
                const rect = el.getBoundingClientRect();
                if (rect.width === 0 || rect.height === 0) continue;
                if (isScrollableAncestor(el)) continue;
                if (rect.right > window.innerWidth + 1.5 || rect.left < -1.5) {
                  clippedItems.push(
                    `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)}[left=${rect.left.toFixed(1)},right=${rect.right.toFixed(1)},vw=${window.innerWidth}]`
                  );
                }
                if (
                  el.matches("form, .cl-card, .cl-cardBox, .cl-rootBox") &&
                  el.clientWidth > 0 &&
                  el.scrollWidth > el.clientWidth + 1.5
                ) {
                  clippedItems.push(
                    `scrollClip:${el.tagName.toLowerCase()}[sw=${el.scrollWidth},cw=${el.clientWidth}]`
                  );
                }
              }

              // Check primary body/input font sizes (>= 14px for primary prose & form inputs)
              const smallInputs: string[] = [];
              for (const inp of document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea")) {
                const st = getComputedStyle(inp);
                if (st.display === "none" || st.visibility === "hidden") continue;
                const r = inp.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) continue;
                const fs = parseFloat(st.fontSize);
                if (fs < 14) smallInputs.push(`${inp.tagName}:${fs}`);
              }

              const smallLandingCopy: string[] = [];
              if (location.pathname === "/") {
                for (const el of document.querySelectorAll(
                  "#policy-decoder p:not([class*='fileNumber']):not([class*='kicker']), #policy-decoder li, [class*='guideRowCopy'] p, [class*='trustListCompact'] span"
                )) {
                  const st = getComputedStyle(el);
                  if (st.display === "none" || st.visibility === "hidden") continue;
                  const fs = parseFloat(st.fontSize);
                  if (fs < 14) smallLandingCopy.push(`${el.tagName}:${fs}`);
                }
              }

              return {
                url: `${location.pathname}${location.hash}`,
                h,
                selected,
                theme: doc.dataset.theme,
                width: window.innerWidth,
                overflow,
                height: doc.scrollHeight,
                clippedCount: clippedItems.length,
                clippedItems: clippedItems.slice(0, 5),
                fontSizesOk: smallInputs.length === 0 && smallLandingCopy.length === 0,
                smallInputs,
                smallLandingCopy,
              };
            });

            appendFileSync(VIEWS_JSONL, `${JSON.stringify({ route, ...row })}\n`, "utf8");

            if (width === 390 || width === 1440) {
              const safeName = route.replace(/[^a-z0-9]/gi, "_");
              await page
                .screenshot({
                  path: path.join(ARTIFACTS_AFTER_DIR, `${safeName}-${theme}-${width}.png`),
                  timeout: 8_000,
                })
                .catch(() => {});
            }

            if (row.overflow > 0) {
              failures.push(`overflow=${row.overflow} on ${route} (${theme}, ${width}px)`);
            }
            if (row.clippedCount > 0) {
              failures.push(
                `clipped=${row.clippedCount} (${row.clippedItems.join("; ")}) on ${route} (${theme}, ${width}px)`
              );
            }
            if (!row.fontSizesOk) {
              failures.push(
                `smallFont on ${route} (${theme}, ${width}px): inputs=${row.smallInputs.join(",")} landing=${row.smallLandingCopy.join(",")}`
              );
            }
          }
        }
      }
    }

    await inspectRoutes(PUBLIC_ROUTES);

    await installSafeBackendMocks(page);
    await authenticate(page);
    await inspectRoutes(PRIVATE_ROUTES);

    expect(failures, `Matrix violations:\n${failures.join("\n")}`).toEqual([]);
  });

  test("2. Landing 390px: reduced height vs 7933px baseline, 1-tap to sample, option change updates result, readable fonts", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForSelector("h1", { timeout: 15_000 });

    const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(scrollHeight).toBeLessThan(7933);
    expect(scrollHeight).toBeLessThan(7400);

    const trySample = page.locator('section[aria-labelledby="hero-title"] a[href="/#policy-decoder"]');
    await expect(trySample).toBeVisible();
    const box = await trySample.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);

    // 1 tap reaches interactive Policy Decoder
    await trySample.click();
    await page.waitForTimeout(350);
    const waitingTab = page.locator(
      '[role="tablist"][aria-label="Policy details to explore"] [role="tab"]',
      { hasText: "Waiting periods" }
    );
    await expect(waitingTab).toBeVisible();
    await expect(page.locator("#policy-decoder h3")).toHaveText(
      "What happens if I choose a different room?"
    );

    // Changing option updates result
    await waitingTab.click();
    await expect(page.locator("#policy-decoder h3")).toHaveText(
      "When would each part of my cover begin?"
    );
    await expect(page.locator('#policy-decoder a[href="/voice-demo"]')).toBeVisible();

    // Font sizes >= 14px on primary decoder/guide/audit body copy
    const minCopySize = await page.evaluate(() => {
      const els = document.querySelectorAll(
        "#policy-decoder [class*='termQuestion'] > p:not([class*='fileNumber']), #policy-decoder [class*='inspection'] li, [class*='guideRowCopy'] p, [class*='trustListCompact'] span"
      );
      let min = 999;
      for (const el of els) {
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < min) min = fs;
      }
      return min;
    });
    expect(minCopySize).toBeGreaterThanOrEqual(14);
  });

  test("3. Workspace case continuity across Ask -> Report -> Review status and #ask / #voice hash modes", async ({
    page,
  }) => {
    await authenticate(page);

    await page.route("**/api/backend/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const p = url.pathname;
      if (p === "/api/backend/me/consents" && req.method() === "GET") {
        return route.fulfill({ json: buildConsentsPayload(["process_comparison"]) });
      }
      if (p === "/api/backend/customer-policies" && req.method() === "GET") {
        return route.fulfill({ json: { policies: [] } });
      }
      if (p === "/api/backend/message" && req.method() === "POST") {
        const body = JSON.parse(req.postData() ?? "{}") as { session_id: string };
        return route.fulfill({
          json: {
            session_id: body.session_id,
            reply: "Synthetic comparison draft prepared for advisor review.",
            delivery_hold: true,
            missing_fields: [],
            escalation: true,
            notification_status: "queued",
            output: null,
          },
        });
      }
      if (p === `/api/backend/sessions/${SAMPLE_CASE_UUID}/report-status` && req.method() === "GET") {
        return route.fulfill({
          json: {
            turn_id: SAMPLE_TURN_UUID,
            report_digest: SAMPLE_DIGEST,
            status: "complete",
            delivery_hold: true,
          },
        });
      }
      if (p === `/api/backend/sessions/${SAMPLE_CASE_UUID}/human-review` && req.method() === "GET") {
        return route.fulfill({
          json: {
            request: {
              request_id: "33333333-4444-4555-8666-777777777777",
              session_id: SAMPLE_CASE_UUID,
              status: "pending",
              requested_at: "2026-12-20T12:00:00Z",
              delivery_hold: true,
              human_connected: false,
              notification_dispatched: false,
            },
          },
        });
      }
      return route.fulfill({ status: 404, json: {} });
    });

    // Direct open with explicit case UUID -> switch to Ask -> send question -> Open report view -> Review status
    await page.goto(`${BASE_URL}/workspace#${SAMPLE_CASE_UUID}`, {
      waitUntil: "domcontentloaded",
    });
    const askTab = page.getByRole("tab", { name: /Ask a question/ });
    await expect(askTab).toBeVisible({ timeout: 15_000 });
    await askTab.click();
    await expect(askTab).toHaveAttribute("aria-selected", "true");

    await page.locator("#question").fill("Check room-rent clause trade-offs");
    await page.getByRole("button", { name: "Send question" }).click();
    await expect(
      page.getByText("Synthetic comparison draft prepared for advisor review.")
    ).toBeVisible();

    // Verify ProductNav Report link carries the same case UUID
    const navReportLink = page.locator('nav[aria-label="Workspace navigation"] a', {
      hasText: "Report",
    });
    await expect(navReportLink).toHaveAttribute("href", `/comparison#${SAMPLE_CASE_UUID}`);

    // Navigate Ask -> Report -> Review status keeping the same case UUID
    await page.getByRole("link", { name: "Open report view" }).click();
    await expect(page).toHaveURL(new RegExp(`/comparison#${SAMPLE_CASE_UUID}$`));
    await expect(page.getByRole("heading", { name: "Your policy report" })).toBeVisible();
    await expect(page.getByText(SAMPLE_CASE_UUID.slice(0, 8).toUpperCase())).toBeVisible();

    await page.getByRole("link", { name: "Review status" }).click();
    await expect(page).toHaveURL(new RegExp(`/handoff#${SAMPLE_CASE_UUID}$`));
    await expect(page.getByRole("heading", { name: "Your review status" })).toBeVisible();
    await expect(page.getByText("Held for independent review")).toBeVisible();

    const readScopedCaseId = async () =>
      page.evaluate(() => {
        const account = window.sessionStorage.getItem("assurely:workspace-account") ?? "";
        if (!account) return "";
        return (
          window.sessionStorage.getItem(
            `assurely:active-case-id:${encodeURIComponent(account)}`
          ) ?? ""
        );
      });

    // Direct URL /workspace#ask and /workspace#voice preserve stored case UUID
    await page.goto(`${BASE_URL}/workspace#ask`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("tab", { name: /Ask a question/ })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(await readScopedCaseId()).toBe(SAMPLE_CASE_UUID);

    await page.goto(`${BASE_URL}/workspace#voice`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("tab", { name: /Talk to Sanjay/ })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(await readScopedCaseId()).toBe(SAMPLE_CASE_UUID);

    // In-page hash link navigation while on /workspace#<uuid> resumes ask mode & switches to #voice while preserving case
    await page.goto(`${BASE_URL}/workspace#${SAMPLE_CASE_UUID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("tab", { name: /Ask a question/ })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await page.evaluate(() => {
      const link = document.createElement("a");
      link.href = "/workspace#voice";
      link.id = "qa-temp-hash-link";
      link.textContent = "Jump voice";
      document.body.appendChild(link);
      link.click();
    });
    await expect(page.getByRole("tab", { name: /Talk to Sanjay/ })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(await readScopedCaseId()).toBe(SAMPLE_CASE_UUID);
  });

  test("4. Auth 4 states (/sign-in & /sign-up): skeleton, settled widget bounds, signed-in recovery, keyboard focus", async ({
    page,
  }) => {
    // State 1: First-paint skeleton observable while Clerk script is delayed
    let releaseClerk!: () => void;
    const clerkGate = new Promise<void>((resolve) => {
      releaseClerk = resolve;
    });
    const clerkRouteHandler = async (route: import("@playwright/test").Route) => {
      await clerkGate;
      await route.continue().catch(() => {});
    };
    await page.route("**/*clerk*.js*", clerkRouteHandler);

    await page.goto(`${BASE_URL}/sign-in`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Checking account access…")).toBeVisible({ timeout: 5_000 });
    await page.unroute("**/*clerk*.js*", clerkRouteHandler);
    releaseClerk();

    // State 2: Settled widget within container width at 320px and 390px
    for (const route of ["/sign-in", "/sign-up"] as const) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded" });
      await page.locator("input:visible").first().waitFor({ timeout: 20_000 });
      if (route === "/sign-up") {
        // Intro copy exists for pre-widget state; once Clerk renders .cl-headerTitle it hides duplicate heading/intro
        await expect(page.getByText(/quick household setup/i)).toBeAttached();
      }
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(150);
        const bounds = await page.evaluate(() => {
          const panel = document.querySelector("[class*='formContent']") ?? document.body;
          const panelRect = panel.getBoundingClientRect();
          const targets = document.querySelectorAll(
            ".cl-card, .cl-socialButtonsBlockButton, .cl-formButtonPrimary"
          );
          const overflows: string[] = [];
          for (const t of targets) {
            const r = t.getBoundingClientRect();
            if (r.width === 0) continue;
            if (r.right > window.innerWidth + 1.5 || r.right > panelRect.right + 2) {
              overflows.push(`${t.className}: r=${r.right} panelR=${panelRect.right}`);
            }
          }
          return {
            docOverflow: document.documentElement.scrollWidth - window.innerWidth,
            overflows,
          };
        });
        expect(bounds.docOverflow).toBeLessThanOrEqual(0);
        expect(bounds.overflows).toEqual([]);
      }
    }

    // State 4: Keyboard focus traversal on /sign-in
    await page.goto(`${BASE_URL}/sign-in`, { waitUntil: "domcontentloaded" });
    await page.locator("input:visible").first().waitFor({ timeout: 20_000 });
    await page.keyboard.press("Tab");
    const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? "");
    expect(activeTag).not.toBe("BODY");

    // State 3: Signed-in recovery state on /sign-in & /sign-up
    await authenticate(page);
    await page.goto(`${BASE_URL}/sign-in`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("region", { name: "Account session recovery" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("link", { name: "Continue to workspace" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out and try again" })).toBeVisible();

    await page.goto(`${BASE_URL}/sign-up`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: "Continue to household setup" })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("5. Guided Intake: 4 steps, keyboard choices, Back preserves selections, inline field errors", async ({
    page,
  }) => {
    await installSafeBackendMocks(page);
    await page.route("**/api/backend/message", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}") as { session_id: string };
      return route.fulfill({
        json: {
          session_id: body.session_id,
          reply: "Synthetic intake case created for your household profile.",
          delivery_hold: true,
          missing_fields: [],
          escalation: false,
          notification_status: "none",
          output: null,
        },
      });
    });

    await authenticate(page);
    await page.goto(`${BASE_URL}/intake`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Who would you like to protect?" })).toBeVisible({
      timeout: 15_000,
    });

    // Step 1 inline field errors
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Select the number of adults to cover.")).toBeVisible();
    await expect(page.getByText("Select the number of children to cover.")).toBeVisible();
    await expect(page.getByText("Enter an age between 18 and 99.")).toBeVisible();
    await expect(page.getByText("Select a treatment city profile.")).toBeVisible();
    await expect(page.locator("#eldest-age")).toHaveAttribute("aria-invalid", "true");

    // Fill Step 1
    await page.getByRole("button", { name: /Adults to cover/i }).click();
    await page.getByRole("option", { name: "2" }).click();
    await page.getByRole("button", { name: /Children to cover/i }).click();
    await page.getByRole("listbox", { name: "Children to cover" }).getByRole("option", { name: "1" }).click();
    await page.locator("#eldest-age").fill("36");
    await page.getByRole("button", { name: /Where would you seek treatment/i }).click();
    await page.getByRole("option", { name: "Metro or major city" }).click();
    await page.getByRole("button", { name: "Continue" }).click();

    // Step 2 keyboard checkbox selection
    await expect(page.getByRole("heading", { name: "What matters most to you?" })).toBeVisible();
    const roomRentCheckbox = page.getByRole("checkbox", {
      name: "Room choices without a room-rent limit",
    });
    await roomRentCheckbox.focus();
    await page.keyboard.press("Space");
    await expect(roomRentCheckbox).toBeChecked();
    await page.getByRole("button", { name: "Continue" }).click();

    // Step 3 inline validation & radio selection
    await expect(
      page.getByRole("heading", { name: "What annual premium range feels comfortable?" })
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(
      page.getByText("Select an annual premium range preference to continue.")
    ).toBeVisible();
    await page.getByRole("radio", { name: "₹15,000–₹25,000 a year" }).check();
    await page.getByRole("button", { name: "Continue" }).click();

    // Step 4 inline validation & Back preservation
    await expect(page.getByRole("heading", { name: "Are you already covered?" })).toBeVisible();
    await page.getByRole("button", { name: "Submit my case" }).click();
    await expect(page.getByText("Select your current cover status to continue.")).toBeVisible();
    await expect(page.getByText("Allow comparison processing before submitting.")).toBeVisible();

    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("radio", { name: "₹15,000–₹25,000 a year" })).toBeChecked();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(
      page.getByRole("checkbox", { name: "Room choices without a room-rent limit" })
    ).toBeChecked();

    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();

    await page.getByRole("radio", { name: "No existing cover" }).check();
    await page.locator("#intake-consent").click();
    await page.getByRole("button", { name: "Submit my case" }).click();

    await expect(page.getByRole("heading", { name: "Case submitted." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Continue this case" })).toBeVisible();
  });

  test("6. Advisor: decision controls hidden before report load, 403 customer rejection vs authorized report", async ({
    page,
  }) => {
    await installSafeBackendMocks(page);

    let mode: "forbidden" | "authorized" = "forbidden";
    await page.route("**/api/backend/advisor-reviews/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (mode === "forbidden") {
        return route.fulfill({ status: 403, json: {} });
      }
      if (url.pathname.endsWith("/snapshot") && req.method() === "POST") {
        return route.fulfill({
          json: {
            session_id: SAMPLE_CASE_UUID,
            report_digest: SAMPLE_DIGEST,
            customer_delivery_authorized: false,
          },
        });
      }
      if (url.pathname === `/api/backend/advisor-reviews/${SAMPLE_DIGEST}` && req.method() === "GET") {
        return route.fulfill({
          json: {
            report_digest: SAMPLE_DIGEST,
            session_id: SAMPLE_CASE_UUID,
            report: buildSampleReport(),
            revision: 1,
            review_status: "pending",
            customer_delivery_authorized: false,
            scenario: {
              items: [
                {
                  publication_digest: SAMPLE_PUB_DIGEST,
                  capabilities: ["coverage_options"],
                  context: {
                    transaction: "issue",
                    transaction_date: "2026-12-20",
                    cover_basis: "individual",
                    selected_options: ["Single private AC room"],
                    entry_age_years: 36,
                    residency: "India",
                    zone: "tier_1",
                    portability: false,
                    continuity: false,
                  },
                },
              ],
            },
          },
        });
      }
      return route.fulfill({ status: 404, json: {} });
    });

    await authenticate(page);
    await page.goto(`${BASE_URL}/advisor`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Advisor workspace" })).toBeVisible({
      timeout: 15_000,
    });

    // Decision controls hidden before report loads
    await expect(page.locator("#review-reason")).toHaveCount(0);
    await expect(page.locator("#review-expiry")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Approve reviewed report" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Revoke approval" })).toHaveCount(0);

    await page.locator("#advisor-case").fill(SAMPLE_CASE_UUID);
    await page.getByRole("button", { name: "Load current case report" }).click();
    await expect(page.locator('[data-slot="inline-alert"][role="alert"]')).toContainText(
      "Your account cannot perform this action."
    );
    await expect(page.locator("#review-reason")).toHaveCount(0);

    // Authorized advisor response reveals controls and cited report
    mode = "authorized";
    await page.getByRole("button", { name: "Load current case report" }).click();
    await expect(page.locator("#review-reason")).toBeVisible();
    await expect(page.locator("#review-expiry")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve reviewed report" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Revoke approval" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Exact report under review" })).toBeVisible();
    await expect(page.getByText("Fictional Policy Wording v1, Section 2.1")).toBeVisible();
  });

  test("7. Keyboard, :focus-visible, Escape focus restoration, and prefers-reduced-motion", async ({
    page,
    browser,
  }) => {
    // TopNav mobile menu Escape restores focus at 390px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    const mobileToggle = page.locator('[aria-controls="mobile-navigation"]');
    await mobileToggle.click();
    await expect(page.locator("#mobile-navigation")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#mobile-navigation")).toHaveCount(0);
    await expect(mobileToggle).toBeFocused();

    // Keyboard Tab + visible :focus-visible outline
    await page.keyboard.press("Tab");
    const focusInfo = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return null;
      const st = getComputedStyle(el);
      return {
        tag: el.tagName,
        focusVisible: el.matches(":focus-visible"),
        outlineStyle: st.outlineStyle,
        outlineWidth: st.outlineWidth,
        boxShadow: st.boxShadow,
      };
    });
    expect(focusInfo).not.toBeNull();
    expect(focusInfo!.focusVisible).toBe(true);
    expect(
      focusInfo!.outlineStyle !== "none" || focusInfo!.boxShadow !== "none"
    ).toBe(true);

    // ProductNav More, Workspace Case and account, VoiceGuideEntryCard prep drawer Escape focus restoration
    await installSafeBackendMocks(page);
    await authenticate(page);
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.goto(`${BASE_URL}/workspace#${SAMPLE_CASE_UUID}`, {
      waitUntil: "domcontentloaded",
    });

    const productMoreSummary = page.locator(
      'nav[aria-label="Workspace navigation"] details summary'
    );
    await productMoreSummary.click();
    await expect(
      page.locator('nav[aria-label="Workspace navigation"] details')
    ).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(
      page.locator('nav[aria-label="Workspace navigation"] details')
    ).not.toHaveAttribute("open", "");
    await expect(productMoreSummary).toBeFocused();

    const caseToolsSummary = page.locator("details", { hasText: "Case and account" }).locator("summary");
    await caseToolsSummary.click();
    await expect(
      page.locator("details", { hasText: "Case and account" })
    ).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(
      page.locator("details", { hasText: "Case and account" })
    ).not.toHaveAttribute("open", "");
    await expect(caseToolsSummary).toBeFocused();

    await page.getByRole("tab", { name: /Talk to Sanjay/ }).click();
    const prepBtn = page.getByRole("button", { name: /Pre-flight & case link/ });
    await prepBtn.click();
    await expect(page.getByText("Before audio connects")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Before audio connects")).toHaveCount(0);
    await expect(prepBtn).toBeFocused();

    // prefers-reduced-motion: reduce check
    const reducedCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    const reducedPage = await reducedCtx.newPage();
    await reducedPage.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await reducedPage.waitForSelector("#policy-decoder");
    const reducedState = await reducedPage.evaluate(() => {
      const mql = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const decoder = document.querySelector("#policy-decoder");
      const opacity = decoder ? getComputedStyle(decoder).opacity : "0";
      return { mql, opacity };
    });
    expect(reducedState.mql).toBe(true);
    expect(reducedState.opacity).toBe("1");
    await reducedCtx.close();
  });
});
