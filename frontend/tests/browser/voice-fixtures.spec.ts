import { test, expect, type Page } from "@playwright/test";
import { createClerkClient } from "@clerk/backend";
import { createCipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const MOCK_USER_UUID = "00000000-0000-4000-8000-000000000001";
const MOCK_SESSION_UUID = "01a67318-7dd7-44ac-b6dd-e11bcb7add40";
const MOCK_ROOM_NAME = "synthetic_room";
const MOCK_ROOM_URL = "wss://server.vaanivoice.ai";
const MOCK_ROOM_TOKEN = "synthetic-scoped-room-token-only";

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
      "Expected CLERK_SECRET_KEY starting with sk_test_ for browser voice fixture tests."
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
    throw new Error("No development Clerk user available for voice fixture tests.");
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

function buildSessionPayload(overrides: Record<string, unknown> = {}) {
  return {
    session_id: MOCK_SESSION_UUID,
    room_name: MOCK_ROOM_NAME,
    phase: "ready",
    state: "reserved",
    allowed: true,
    synthetic: true,
    expires_at: new Date(Date.now() + 120_000).toISOString(),
    end_requested: false,
    reserved_seconds: 120,
    consumed_seconds: 0,
    ...overrides,
  };
}

async function installVoiceHarness(
  page: Page,
  options: { denyMic?: boolean } = {}
) {
  await page.addInitScript(({ denyMic }) => {
    const harness = {
      getUserMediaCalls: 0,
      stoppedTracks: 0,
      connectCalls: 0,
      disconnectCalls: 0,
      startAudioCalls: 0,
      micCalls: [] as boolean[],
      listener: null as ((event: string, value?: string) => void) | null,
      emit(event: string, value?: string) {
        this.listener?.(event, value);
      },
    };
    (window as unknown as { __VOICE_HARNESS__: typeof harness }).__VOICE_HARNESS__ =
      harness;

    const fakeMediaDevices = {
      getUserMedia: async () => {
        harness.getUserMediaCalls += 1;
        if (denyMic) {
          throw new DOMException("User denied microphone access", "NotAllowedError");
        }
        const track = {
          kind: "audio",
          enabled: true,
          readyState: "live",
          stop: () => {
            harness.stoppedTracks += 1;
          },
        };
        return {
          getTracks: () => [track],
          getAudioTracks: () => [track],
          getVideoTracks: () => [],
        } as unknown as MediaStream;
      },
    };

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: fakeMediaDevices,
    });

    (
      window as unknown as {
        __ASSURELY_VOICE_ROOM_FACTORY__?: () => unknown;
      }
    ).__ASSURELY_VOICE_ROOM_FACTORY__ = () => ({
      connect: async () => {
        harness.connectCalls += 1;
      },
      disconnect: async () => {
        harness.disconnectCalls += 1;
      },
      microphone: async (enabled: boolean) => {
        harness.micCalls.push(enabled);
      },
      startAudio: async () => {
        harness.startAudioCalls += 1;
      },
      subscribe: (listener: (event: string, value?: string) => void) => {
        harness.listener = listener;
        return () => {
          if (harness.listener === listener) harness.listener = null;
        };
      },
    });
  }, options);
}

test.describe("Voice development local-fixture protection & recovery", () => {
  test.setTimeout(60_000);

  test("1. Mic denial stops before consent writes or provider session dispatch", async ({
    page,
  }) => {
    await authenticate(page);
    await installVoiceHarness(page, { denyMic: true });

    const consentPosts: string[] = [];
    const sessionPosts: string[] = [];

    await page.route("**/api/backend/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (
        url.pathname === "/api/backend/voice/development/availability" &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: { enabled: true, synthetic: true, billing_enabled: false },
        });
      }
      if (url.pathname === "/api/backend/consent" && req.method() === "POST") {
        consentPosts.push(req.postData() ?? "");
        return route.fulfill({ status: 500, json: {} });
      }
      if (
        url.pathname === "/api/backend/voice/development/sessions" &&
        req.method() === "POST"
      ) {
        sessionPosts.push(req.postData() ?? "");
        return route.fulfill({ status: 500, json: {} });
      }
      return route.fulfill({ status: 503, json: {} });
    });

    await page.goto(`${BASE_URL}/voice-development`, {
      waitUntil: "domcontentloaded",
    });

    // Zero mic request on mount
    const mountMediaCalls = await page.evaluate(
      () =>
        (
          window as unknown as {
            __VOICE_HARNESS__: { getUserMediaCalls: number };
          }
        ).__VOICE_HARNESS__.getUserMediaCalls
    );
    expect(mountMediaCalls).toBe(0);

    const startBtn = page.getByRole("button", {
      name: "Allow audio and start call",
    });
    await expect(startBtn).toBeEnabled({ timeout: 15_000 });
    await startBtn.click();

    await expect(
      page.getByText(/Chrome blocked microphone capture/)
    ).toBeVisible();
    expect(consentPosts).toHaveLength(0);
    expect(sessionPosts).toHaveLength(0);
  });

  test("2. Partial consent failure stops before /sessions dispatch and remains retryable", async ({
    page,
  }) => {
    await authenticate(page);
    await installVoiceHarness(page);

    const consentScopes: string[] = [];
    const sessionPosts: string[] = [];
    let failVendorConsent = true;

    await page.route("**/api/backend/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (
        url.pathname === "/api/backend/voice/development/availability" &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: { enabled: true, synthetic: true, billing_enabled: false },
        });
      }
      if (url.pathname === "/api/backend/consent" && req.method() === "POST") {
        const body = JSON.parse(req.postData() ?? "{}") as {
          scope: string;
          action: string;
        };
        consentScopes.push(body.scope);
        if (body.scope === "voice_vendor_processing" && failVendorConsent) {
          return route.fulfill({ status: 500, json: {} });
        }
        return route.fulfill({
          json: {
            scope: body.scope,
            status: body.action === "grant" ? "granted" : "revoked",
            user_id: MOCK_USER_UUID,
            timestamp: new Date().toISOString(),
          },
        });
      }
      if (
        url.pathname === "/api/backend/voice/development/sessions" &&
        req.method() === "POST"
      ) {
        sessionPosts.push(req.postData() ?? "");
        return route.fulfill({ status: 201, json: buildSessionPayload() });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}/connect` &&
        req.method() === "POST"
      ) {
        return route.fulfill({
          json: buildSessionPayload({
            url: MOCK_ROOM_URL,
            token: MOCK_ROOM_TOKEN,
          }),
        });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}/authorization` &&
        req.method() === "GET"
      ) {
        return route.fulfill({ json: buildSessionPayload() });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}` &&
        req.method() === "GET"
      ) {
        return route.fulfill({ json: buildSessionPayload() });
      }
      return route.fulfill({ status: 503, json: {} });
    });

    await page.goto(`${BASE_URL}/voice-development`, {
      waitUntil: "domcontentloaded",
    });

    const startBtn = page.getByRole("button", {
      name: "Allow audio and start call",
    });
    await expect(startBtn).toBeEnabled({ timeout: 15_000 });
    await startBtn.click();

    await expect(
      page.getByText(/Audio permissions could not be saved/)
    ).toBeVisible();
    expect(consentScopes).toEqual([
      "voice_microphone",
      "voice_vendor_processing",
    ]);
    expect(sessionPosts).toHaveLength(0);

    // Probe stopped its tracks immediately after probing
    const stoppedTracks = await page.evaluate(
      () =>
        (
          window as unknown as {
            __VOICE_HARNESS__: { stoppedTracks: number };
          }
        ).__VOICE_HARNESS__.stoppedTracks
    );
    expect(stoppedTracks).toBeGreaterThanOrEqual(1);

    // Retry remains enabled and succeeds once consent endpoint recovers
    await expect(startBtn).toBeEnabled();
    failVendorConsent = false;
    await startBtn.click();
    await expect(page.getByText("Mic live", { exact: true }).first()).toBeVisible();
    expect(sessionPosts).toHaveLength(1);
  });

  test("3. Retry on uncertain start reuses the exact stored idempotency_key", async ({
    page,
  }) => {
    await authenticate(page);
    await installVoiceHarness(page);

    const idempotencyKeys: string[] = [];
    let failFirstStart = true;

    await page.route("**/api/backend/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (
        url.pathname === "/api/backend/voice/development/availability" &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: { enabled: true, synthetic: true, billing_enabled: false },
        });
      }
      if (url.pathname === "/api/backend/consent" && req.method() === "POST") {
        const body = JSON.parse(req.postData() ?? "{}") as {
          scope: string;
          action: string;
        };
        return route.fulfill({
          json: {
            scope: body.scope,
            status: body.action === "grant" ? "granted" : "revoked",
            user_id: MOCK_USER_UUID,
            timestamp: new Date().toISOString(),
          },
        });
      }
      if (
        url.pathname === "/api/backend/voice/development/sessions" &&
        req.method() === "POST"
      ) {
        const body = JSON.parse(req.postData() ?? "{}") as {
          idempotency_key: string;
        };
        idempotencyKeys.push(body.idempotency_key);
        if (failFirstStart) {
          failFirstStart = false;
          return route.fulfill({ status: 503, json: {} });
        }
        return route.fulfill({ status: 201, json: buildSessionPayload() });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}/connect` &&
        req.method() === "POST"
      ) {
        return route.fulfill({
          json: buildSessionPayload({
            url: MOCK_ROOM_URL,
            token: MOCK_ROOM_TOKEN,
          }),
        });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}/authorization` &&
        req.method() === "GET"
      ) {
        return route.fulfill({ json: buildSessionPayload() });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}` &&
        req.method() === "GET"
      ) {
        return route.fulfill({ json: buildSessionPayload() });
      }
      return route.fulfill({ status: 503, json: {} });
    });

    await page.goto(`${BASE_URL}/voice-development`, {
      waitUntil: "domcontentloaded",
    });

    const startBtn = page.getByRole("button", {
      name: "Allow audio and start call",
    });
    await expect(startBtn).toBeEnabled({ timeout: 15_000 });
    await startBtn.click();

    await expect(
      page.getByText(/The start request could not be confirmed/)
    ).toBeVisible();

    const recoverBtn = page.getByRole("button", {
      name: "Allow audio and recover call",
    });
    await expect(recoverBtn).toBeVisible();
    await recoverBtn.click();

    await expect(
      page.getByText(/Mic muted\. Select Enable microphone before speaking\./)
    ).toBeVisible();
    expect(idempotencyKeys).toHaveLength(2);
    expect(idempotencyKeys[0]).toBeTruthy();
    expect(idempotencyKeys[1]).toBe(idempotencyKeys[0]);
  });

  test("4. Reconnecting -> connected stays muted and requires explicit Enable microphone", async ({
    page,
  }) => {
    await authenticate(page);
    await installVoiceHarness(page);

    let sessionCreates = 0;

    await page.route("**/api/backend/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (
        url.pathname === "/api/backend/voice/development/availability" &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: { enabled: true, synthetic: true, billing_enabled: false },
        });
      }
      if (url.pathname === "/api/backend/consent" && req.method() === "POST") {
        const body = JSON.parse(req.postData() ?? "{}") as {
          scope: string;
          action: string;
        };
        return route.fulfill({
          json: {
            scope: body.scope,
            status: body.action === "grant" ? "granted" : "revoked",
            user_id: MOCK_USER_UUID,
            timestamp: new Date().toISOString(),
          },
        });
      }
      if (
        url.pathname === "/api/backend/voice/development/sessions" &&
        req.method() === "POST"
      ) {
        sessionCreates += 1;
        return route.fulfill({ status: 201, json: buildSessionPayload() });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}/connect` &&
        req.method() === "POST"
      ) {
        return route.fulfill({
          json: buildSessionPayload({
            phase: "connected",
            state: "active",
            url: MOCK_ROOM_URL,
            token: MOCK_ROOM_TOKEN,
          }),
        });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}/authorization` &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: buildSessionPayload({ phase: "connected", state: "active" }),
        });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}` &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: buildSessionPayload({ phase: "connected", state: "active" }),
        });
      }
      return route.fulfill({ status: 503, json: {} });
    });

    await page.goto(`${BASE_URL}/voice-development`, {
      waitUntil: "domcontentloaded",
    });

    const startBtn = page.getByRole("button", {
      name: "Allow audio and start call",
    });
    await expect(startBtn).toBeEnabled({ timeout: 15_000 });
    await startBtn.click();

    await expect(page.getByText("Mic live", { exact: true }).first()).toBeVisible();

    // Simulate network drop -> reconnecting via MediaRoom test seam
    await page.evaluate(() => {
      (
        window as unknown as {
          __VOICE_HARNESS__: { emit: (e: string, v?: string) => void };
        }
      ).__VOICE_HARNESS__.emit("reconnecting");
    });

    await expect(
      page.getByText(/Reconnecting to the same session\. Your microphone is muted\./)
    ).toBeVisible();
    await expect(page.getByText("Mic muted", { exact: true }).first()).toBeVisible();

    // Simulate transport recovery -> connected
    await page.evaluate(() => {
      (
        window as unknown as {
          __VOICE_HARNESS__: { emit: (e: string, v?: string) => void };
        }
      ).__VOICE_HARNESS__.emit("connected");
    });

    const enableMicBtn = page.getByRole("button", {
      name: "Enable microphone",
    });
    await expect(enableMicBtn).toBeVisible();
    await expect(enableMicBtn).toBeEnabled();
    await expect(page.getByText("Mic muted", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Mic live", { exact: true })).toHaveCount(0);

    const harnessState = await page.evaluate(() => {
      const h = (
        window as unknown as {
          __VOICE_HARNESS__: { connectCalls: number; micCalls: boolean[] };
        }
      ).__VOICE_HARNESS__;
      return { connectCalls: h.connectCalls, micCalls: h.micCalls };
    });
    expect(sessionCreates).toBe(1);
    expect(harnessState.connectCalls).toBe(1);
    expect(harnessState.micCalls.at(-1)).toBe(false);
  });

  test("5. playback-blocked clears Guide speaking and reveals Allow audio playback", async ({
    page,
  }) => {
    await authenticate(page);
    await installVoiceHarness(page);

    await page.route("**/api/backend/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (
        url.pathname === "/api/backend/voice/development/availability" &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: { enabled: true, synthetic: true, billing_enabled: false },
        });
      }
      if (url.pathname === "/api/backend/consent" && req.method() === "POST") {
        const body = JSON.parse(req.postData() ?? "{}") as {
          scope: string;
          action: string;
        };
        return route.fulfill({
          json: {
            scope: body.scope,
            status: body.action === "grant" ? "granted" : "revoked",
            user_id: MOCK_USER_UUID,
            timestamp: new Date().toISOString(),
          },
        });
      }
      if (
        url.pathname === "/api/backend/voice/development/sessions" &&
        req.method() === "POST"
      ) {
        return route.fulfill({ status: 201, json: buildSessionPayload() });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}/connect` &&
        req.method() === "POST"
      ) {
        return route.fulfill({
          json: buildSessionPayload({
            phase: "connected",
            state: "active",
            url: MOCK_ROOM_URL,
            token: MOCK_ROOM_TOKEN,
          }),
        });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}/authorization` &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: buildSessionPayload({ phase: "connected", state: "active" }),
        });
      }
      if (
        url.pathname ===
          `/api/backend/voice/development/sessions/${MOCK_SESSION_UUID}` &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: buildSessionPayload({ phase: "connected", state: "active" }),
        });
      }
      return route.fulfill({ status: 503, json: {} });
    });

    await page.goto(`${BASE_URL}/voice-development`, {
      waitUntil: "domcontentloaded",
    });

    const startBtn = page.getByRole("button", {
      name: "Allow audio and start call",
    });
    await expect(startBtn).toBeEnabled({ timeout: 15_000 });
    await startBtn.click();

    await expect(page.getByText("Mic live", { exact: true }).first()).toBeVisible();

    // Remote speaker starts speaking -> Guide speaking visible
    await page.evaluate(() => {
      (
        window as unknown as {
          __VOICE_HARNESS__: { emit: (e: string, v?: string) => void };
        }
      ).__VOICE_HARNESS__.emit("remote-activity", "speaking");
    });
    await expect(page.getByText("Guide speaking", { exact: true })).toBeVisible();

    // Playback blocked -> Guide speaking suppressed and Allow audio playback button rendered
    await page.evaluate(() => {
      const h = (
        window as unknown as {
          __VOICE_HARNESS__: { emit: (e: string, v?: string) => void };
        }
      ).__VOICE_HARNESS__;
      h.emit("playback-blocked");
      h.emit("remote-activity", "speaking");
    });

    const allowPlaybackBtn = page.getByRole("button", {
      name: "Allow audio playback",
    });
    await expect(allowPlaybackBtn).toBeVisible();
    await expect(page.getByText("Guide speaking", { exact: true })).toHaveCount(0);

    // Clicking Allow audio playback resolves block and allows speaking state again
    await allowPlaybackBtn.click();
    await expect(allowPlaybackBtn).toHaveCount(0);

    await page.evaluate(() => {
      (
        window as unknown as {
          __VOICE_HARNESS__: { emit: (e: string, v?: string) => void };
        }
      ).__VOICE_HARNESS__.emit("remote-activity", "speaking");
    });
    await expect(page.getByText("Guide speaking", { exact: true })).toBeVisible();

    const startAudioCalls = await page.evaluate(
      () =>
        (
          window as unknown as {
            __VOICE_HARNESS__: { startAudioCalls: number };
          }
        ).__VOICE_HARNESS__.startAudioCalls
    );
    expect(startAudioCalls).toBe(1);
  });

  test("6. VoiceDemo and VoiceDevelopment stay overflow-free at 320px/390px in light & dark themes", async ({
    page,
  }) => {
    await authenticate(page);
    await installVoiceHarness(page);

    await page.route("**/api/backend/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (
        url.pathname === "/api/backend/voice/development/availability" &&
        req.method() === "GET"
      ) {
        return route.fulfill({
          json: { enabled: true, synthetic: true, billing_enabled: false },
        });
      }
      if (
        url.pathname === "/api/backend/voice/entitlement" &&
        req.method() === "GET"
      ) {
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
      if (
        url.pathname === "/api/backend/voice/active" &&
        req.method() === "GET"
      ) {
        return route.fulfill({ json: { session: null } });
      }
      return route.fulfill({ status: 503, json: {} });
    });

    for (const route of ["/voice-demo", "/voice-development"]) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded" });
      await expect(page.locator("h1")).toBeVisible({ timeout: 15_000 });
      if (route === "/voice-demo") {
        await expect(page.getByText("SIMULATION · NO AUDIO").first()).toBeVisible();
      }
      const micCalls = await page.evaluate(
        () =>
          (
            window as unknown as {
              __VOICE_HARNESS__: { getUserMediaCalls: number };
            }
          ).__VOICE_HARNESS__.getUserMediaCalls
      );
      expect(micCalls).toBe(0);

      for (const theme of ["light", "dark"]) {
        await page.evaluate(
          (t) => {
            document.documentElement.dataset.theme = t;
          },
          theme
        );
        for (const width of [320, 390]) {
          await page.setViewportSize({ width, height: 844 });
          const metrics = await page.evaluate(() => {
            const overflow =
              document.documentElement.scrollWidth - window.innerWidth;
            const stage = document.querySelector("[data-voice-stage]");
            const heading = stage?.querySelector("h1");
            const colors = (value: string) => (value.match(/rgba?\([^)]+\)/g) ?? [])
              .map(color => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number));
            const luminance = (rgb: number[]) => rgb.reduce((sum, channel, index) => {
              const value = channel / 255;
              const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
              return sum + linear * [0.2126, 0.7152, 0.0722][index];
            }, 0);
            const foreground = colors(heading ? getComputedStyle(heading).color : "")[0];
            const backgrounds = colors(stage ? getComputedStyle(stage).backgroundImage : "");
            const contrasts = foreground ? backgrounds.map(background => {
              const a = luminance(foreground), b = luminance(background);
              return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            }) : [];
            return {
              overflow,
              contrast: contrasts.length ? Math.min(...contrasts) : 0,
            };
          });
          expect(metrics.overflow, `${route} ${theme} ${width}px overflow`).toBeLessThanOrEqual(0);
          expect(metrics.contrast, `${route} ${theme} heading contrast`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
