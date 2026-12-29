import { NextResponse } from "next/server";
import { accessToken, sameOrigin } from "@/lib/server-session";
import { ContractError, object, identifier, messageRequest, consentRequest, decisionRequest, digest } from "@/lib/api-contracts";
import { humanReviewCommand, humanReviewJSONCommand } from "@/lib/api-contracts";
import { bindCaseCommand, bindCaseJSONCommand } from "@/lib/voice/case-contracts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;

const uuid = "[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}";
const digestPattern = "[a-f0-9]{64}";
const routes: [string, RegExp][] = [
  ["GET", /^me(?:\/consents)?$/],
  ["GET", /^voice\/entitlement$/],
  ["GET", /^voice\/active$/],
  ["GET", /^billing\/summary$/],
  ["POST", /^billing\/checkout$/],
  ["POST", /^billing\/subscriptions\/sub_[A-Za-z0-9]{1,100}\/(?:cancel|refund)$/],
  ["GET", new RegExp(`^billing/invoices/${uuid}/receipt$`)],
  ["GET", /^voice\/development\/(?:availability|release-status)$/],
  ["POST", /^voice\/development\/(?:sessions|billing\/checkout)$/],
  ["GET", new RegExp(`^voice/development/cases/${uuid}/evidence$`)],
  ["POST", new RegExp(`^voice/development/cases/${uuid}/turn$`)],
  ["POST", /^voice\/development\/recaps$/],
  ["GET", new RegExp(`^voice/development/recaps/${uuid}$`)],
  ["DELETE", new RegExp(`^voice/development/recaps/${uuid}$`)],
  ["GET", new RegExp(`^voice/development/sessions/${uuid}(?:/authorization)?$`)],
  ["POST", new RegExp(`^voice/development/sessions/${uuid}/(?:connect|end)$`)],
  ["GET", new RegExp(`^voice/development/sessions/${uuid}/(?:case-binding|captions|activity-recap)$`)],
  ["POST", new RegExp(`^voice/development/sessions/${uuid}/case-binding$`)],
  ["POST", /^voice\/sessions$/],
  ["GET", new RegExp(`^voice/sessions/${uuid}$`)],
  ["POST", new RegExp(`^voice/sessions/${uuid}/(?:end|turn)$`)],
  ["POST", /^message$/],
  ["POST", /^consent$/],
  ["GET", /^scenario-history$/],
  ["DELETE", /^scenario-history$/],
  ["POST", /^scenario-history\/mutations$/],
  ["DELETE", /^profile-memory$/],
  ["GET", new RegExp(`^session/${uuid}$`)],
  ["GET", new RegExp(`^sessions/${uuid}/report-status$`)],
  ["GET", new RegExp(`^sessions/${uuid}/human-review$`)],
  ["POST", new RegExp(`^sessions/${uuid}/human-review$`)],
  ["POST", new RegExp(`^sessions/${uuid}/(?:report-release|recover-turn)$`)],
  ["POST", new RegExp(`^advisor-reviews/sessions/${uuid}/snapshot$`)],
  ["GET", new RegExp(`^advisor-reviews/${digestPattern}$`)],
  ["POST", new RegExp(`^advisor-reviews/${digestPattern}/decisions$`)],
];
const SAFE_UPSTREAM_ERRORS: Record<string, { code: string; detail: string; statuses: number[] }> = {
  "A verified bearer token is required.": { code: "auth_required", detail: "Sign in again to continue with this case.", statuses: [401] },
  "An authenticated session cannot be continued anonymously.": { code: "auth_required", detail: "Sign in again to continue this case.", statuses: [401] },
  "A verified bearer token is required to access this session.": { code: "auth_required", detail: "Sign in again to access this case.", statuses: [401] },
  "Current comparison-processing consent is required.": { code: "consent_required", detail: "Allow current comparison-processing consent before continuing.", statuses: [403] },
  "Scenario history storage consent is required.": { code: "scenario_consent_required", detail: "Allow optional account scenario sync before reading or saving.", statuses: [403] },
  "Saved scenario not found.": { code: "scenario_not_found", detail: "Saved scenario not found.", statuses: [404] },
  "Scenario history changed on another device. Refresh before saving.": { code: "scenario_revision_conflict", detail: "Scenario history changed on another device. Refresh before saving.", statuses: [409] },
  "This scenario request key was used for a different change.": { code: "scenario_request_conflict", detail: "This scenario request key was used for a different change.", statuses: [409] },
  "Scenario history is full. Remove a scenario before adding another.": { code: "scenario_history_full", detail: "Scenario history is full. Remove a scenario before adding another.", statuses: [409] },
  "Check the fictional scenario details.": { code: "invalid_scenario_history", detail: "Check the fictional scenario details and try again.", statuses: [422] },
  "Scenario mutation request is too large.": { code: "scenario_payload_too_large", detail: "Scenario mutation request is too large.", statuses: [413] },
  "Scenario history storage is unavailable.": { code: "scenario_storage_unavailable", detail: "Account scenario storage is temporarily unavailable.", statuses: [503] },
  "You do not have permission to continue this session.": { code: "session_forbidden", detail: "Your account cannot continue this case.", statuses: [403] },
  "You do not have permission to access this session.": { code: "session_forbidden", detail: "Your account cannot access this case.", statuses: [403] },
  "Session not found.": { code: "session_not_found", detail: "This case could not be found.", statuses: [404] },
  "Current report is unavailable.": { code: "report_unavailable", detail: "No report is recorded for this case yet.", statuses: [404] },
  "Current report checkpoint is unavailable.": { code: "report_checkpoint_missing", detail: "Current report checkpoint is unavailable.", statuses: [404] },
  "The user_id for an existing session cannot be changed.": { code: "session_owner_mismatch", detail: "This case is already linked to a different account.", statuses: [409] },
  "This isolated test case was already processed.": { code: "test_case_processed", detail: "This isolated test case was already processed.", statuses: [409] },
  "Durable recovery is unavailable in development mode.": { code: "recovery_unavailable_dev", detail: "Durable recovery is unavailable in development mode.", statuses: [409] },
  "Reviewed report release is disabled in development mode.": { code: "release_disabled_dev", detail: "Reviewed report release is disabled in development mode.", statuses: [409] },
  "Report evidence cannot be staged.": { code: "report_cannot_stage", detail: "Report evidence cannot be staged yet. Refresh the case status.", statuses: [409] },
  "Read and accept the current consent purpose before granting.": { code: "consent_version_mismatch", detail: "Review and accept the current consent purpose before granting.", statuses: [422] },
  "Invalid message request.": { code: "invalid_message", detail: "Check the question details and try again.", statuses: [422] },
  "Invalid reviewed comparison scenario.": { code: "invalid_scenario", detail: "Check the comparison scenario details and try again.", statuses: [422] },
  "Invalid recovery request.": { code: "invalid_recovery", detail: "Check the recovery request details and try again.", statuses: [422] },
  "Invalid report release request.": { code: "invalid_release", detail: "Check the release request details and try again.", statuses: [422] },
  "Invalid human review request.": { code: "invalid_human_review", detail: "Check the human review request and try again.", statuses: [422] },
  "Invalid advisor decision.": { code: "invalid_advisor_decision", detail: "Check the advisor decision details and try again.", statuses: [422] },
  "Invalid case binding request.": { code: "invalid_case_binding", detail: "Check the case binding request and try again.", statuses: [422] },
  "Durable graph runtime is unavailable.": { code: "graph_runtime_unavailable", detail: "Case processing runtime is temporarily unavailable. Retry shortly.", statuses: [503] },
  "Identity storage is unavailable.": { code: "identity_storage_unavailable", detail: "Identity storage is unavailable.", statuses: [503] },
  "Live voice is not configured. The mock prototype is disabled.": { code: "voice_unavailable", detail: "Live voice is not configured. The mock prototype is disabled.", statuses: [503] },
  "Subscription test mode is unavailable.": { code: "billing_test_unavailable", detail: "Subscription test mode is unavailable.", statuses: [503] },
  "Subscription testing is limited to development identities.": { code: "billing_test_forbidden", detail: "Subscription testing is limited to development identities.", statuses: [403] },
  "Razorpay test plan ID is not configured for Voice Starter.": { code: "billing_plan_missing", detail: "Razorpay test plan ID is not configured for Voice Starter.", statuses: [503] },
  "Razorpay test plan ID is not configured for Family Pro.": { code: "billing_plan_missing", detail: "Razorpay test plan ID is not configured for Family Pro.", statuses: [503] },
  "An existing subscription requires reconciliation.": { code: "billing_sub_pending", detail: "An existing subscription requires reconciliation.", statuses: [409] },
  "Checkout outcome is uncertain; operator reconciliation is required.": { code: "billing_checkout_uncertain", detail: "Checkout outcome is uncertain; operator reconciliation is required.", statuses: [503] },
  "Cancellation outcome is uncertain; refresh billing status before retrying.": { code: "billing_cancel_uncertain", detail: "Cancellation outcome is uncertain; refresh billing status before retrying.", statuses: [503] },
  "Refund outcome is uncertain; operator reconciliation is required.": { code: "billing_refund_uncertain", detail: "Refund outcome is uncertain; operator reconciliation is required.", statuses: [503] },
  "Subscription not found.": { code: "billing_sub_missing", detail: "Subscription not found.", statuses: [404] },
  "Invoice not found.": { code: "billing_invoice_missing", detail: "Invoice not found.", statuses: [404] },
  "No paid invoice is available to refund yet.": { code: "billing_invoice_empty", detail: "No paid invoice is available to refund yet.", statuses: [409] },
  "This invoice has already been refunded.": { code: "billing_already_refunded", detail: "This invoice has already been refunded.", statuses: [409] },
  "Refund window closed (available within 7 calendar days of payment).": { code: "billing_refund_expired", detail: "Refund window closed (available within 7 calendar days of payment).", statuses: [409] },
  "Refund unavailable after 2 or more voice minutes have been used in this period.": { code: "billing_refund_used", detail: "Refund unavailable after 2 or more voice minutes have been used in this period.", statuses: [409] },
  "Subscription is already cancelled.": { code: "billing_already_cancelled", detail: "Subscription is already cancelled.", statuses: [409] },
  "Renewal cancellation has already been requested.": { code: "billing_cancel_pending", detail: "Renewal cancellation has already been requested.", statuses: [409] },
  "Advisor authorization is not configured.": { code: "advisor_auth_unconfigured", detail: "Advisor authorization is not configured on the service.", statuses: [503] },
  "Human review identity is not configured.": { code: "human_review_unconfigured", detail: "Human review is not configured on the service.", statuses: [503] },
  "Restricted diagnostics unavailable.": { code: "diagnostics_unavailable", detail: "Service diagnostics are temporarily unavailable. Retry shortly.", statuses: [503] },
};

async function safeUpstreamError(upstream: Response): Promise<{ detail: string; code?: string }> {
  const fallback = { detail: "The request could not be completed." };
  if (![401, 403, 404, 409, 422, 429, 503].includes(upstream.status)) {
    await upstream.body?.cancel();
    return fallback;
  }
  const contentType = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    await upstream.body?.cancel();
    return fallback;
  }
  try {
    const raw = await limitedText(upstream, 4_096);
    const parsed: unknown = JSON.parse(raw);
    const detail = parsed && typeof parsed === "object" && !Array.isArray(parsed) && "detail" in parsed && typeof parsed.detail === "string"
      ? parsed.detail.trim()
      : "";
    const matched = detail ? SAFE_UPSTREAM_ERRORS[detail] : undefined;
    if (matched && matched.statuses.includes(upstream.status)) {
      return { detail: matched.detail, code: matched.code };
    }
  } catch { /* Fall back to static generic detail without reflecting raw content. */ }
  return fallback;
}

const empty = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

function command(path: string, value: unknown): unknown {
  const data = object(value);
  if (path === "message") return messageRequest(data);
  if (path === "consent") return consentRequest(data);
  if (path === "scenario-history/mutations") {
    const action = data.action;
    if (action === "upsert") {
      if (Object.keys(data).some(key => !["action", "request_key", "expected_revision", "entry"].includes(key))) throw new ContractError();
      const revision = data.expected_revision;
      if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) throw new ContractError();
      const entry = object(data.entry);
      if (Object.keys(entry).some(key => !["id", "value"].includes(key))) throw new ContractError();
      return { action: "upsert", request_key: identifier(data.request_key), expected_revision: revision, entry: { id: identifier(entry.id), value: entry.value } };
    }
    if (action === "delete") {
      if (Object.keys(data).some(key => !["action", "request_key", "expected_revision", "entry_id"].includes(key))) throw new ContractError();
      const revision = data.expected_revision;
      if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) throw new ContractError();
      return { action: "delete", request_key: identifier(data.request_key), expected_revision: revision, entry_id: identifier(data.entry_id) };
    }
    throw new ContractError();
  }
  if (/\/human-review$/.test(path)) return humanReviewCommand(data);
  if (/\/case-binding$/.test(path)) return bindCaseCommand(data);
  if (/^voice\/development\/cases\/.+\/turn$/.test(path)) {
    if (Object.keys(data).length !== 1 || typeof data.text !== "string" || !data.text.trim() || data.text.length > 4000) throw new ContractError();
    return { text: data.text };
  }
  if (path === "voice/development/recaps") {
    if (Object.keys(data).some(key => !["idempotency_key", "case_id"].includes(key))) throw new ContractError();
    return { idempotency_key: identifier(data.idempotency_key), case_id: identifier(data.case_id) };
  }
  if (path === "billing/checkout") {
    if (Object.keys(data).some(key => !["plan_code", "idempotency_key"].includes(key)) ||
        !["voice_starter", "family_pro"].includes(String(data.plan_code))) throw new ContractError();
    return { plan_code: data.plan_code, idempotency_key: identifier(data.idempotency_key) };
  }
  if (/^billing\/subscriptions\/.+\/(?:cancel|refund)$/.test(path)) {
    if (Object.keys(data).some(key => !["idempotency_key", "reason"].includes(key))) throw new ContractError();
    if (data.reason !== undefined && data.reason !== null && (typeof data.reason !== "string" || data.reason.length > 240)) throw new ContractError();
    return {
      idempotency_key: identifier(data.idempotency_key),
      ...(typeof data.reason === "string" ? { reason: data.reason } : {}),
    };
  }
  if (["voice/development/sessions", "voice/development/billing/checkout"].includes(path)) {
    if (Object.keys(data).length !== 1) throw new ContractError();
    return { idempotency_key: identifier(data.idempotency_key) };
  }
  if (/^voice\/development\/sessions\//.test(path)) {
    if (Object.keys(data).length) throw new ContractError();
    return {};
  }
  if (path === "voice/sessions") {
    if (Object.keys(data).some(key => !["language", "idempotency_key"].includes(key)) ||
        !["en", "hi", "hinglish"].includes(String(data.language))) throw new ContractError();
    return { language: data.language, idempotency_key: identifier(data.idempotency_key) };
  }
  if (/\/turn$/.test(path)) {
    if (Object.keys(data).length !== 1 || !["copay", "estimate", "agent_claim", "human_review"].includes(String(data.prompt))) throw new ContractError();
    return { prompt: data.prompt };
  }
  if (/\/end$/.test(path)) {
    if (Object.keys(data).some(key => key !== "idempotency_key")) throw new ContractError();
    return data.idempotency_key === undefined ? {} : { idempotency_key: identifier(data.idempotency_key) };
  }
  if (/\/decisions$/.test(path)) return decisionRequest(data);
  if (/\/(report-release|recover-turn)$/.test(path)) {
    const allowed = path.endsWith("report-release") ? ["turn_id", "report_digest", "request_key"] : ["turn_id", "request_key"];
    if (Object.keys(data).some(key => !allowed.includes(key))) throw new ContractError();
    return { turn_id: identifier(data.turn_id), request_key: identifier(data.request_key),
      ...(path.endsWith("report-release") ? { report_digest: digest(data.report_digest) } : {}) };
  }
  if (Object.keys(data).length) throw new ContractError();
  return {};
}

async function limitedText(input: Request | Response, limit: number) {
  const reader = input.body?.getReader();
  if (!reader) return "";
  const parts: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) { await reader.cancel(); throw new RangeError("Body exceeds limit"); }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(parts).toString("utf8");
}

async function handle(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const path = (await context.params).path.join("/");
  if (!routes.some(([method, pattern]) => method === request.method && pattern.test(path))) {
    return empty(404);
  }
  let stage = "request";
  let stopTimeout: (() => void) | undefined;
  function upstreamSignal(timeoutMs: number) {
    stopTimeout?.();
    // Next.js can supply a Node AbortSignal while the Worker fetch uses a
    // workerd AbortSignal. Bridge cancellation through the native controller.
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const source = request.signal;
    if (source?.aborted) cancel();
    else source?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, timeoutMs);
    stopTimeout = () => {
      clearTimeout(timer);
      source?.removeEventListener("abort", cancel);
    };
    return controller.signal;
  }
  try {
    const writes = request.method !== "GET";
    if (writes && (!sameOrigin(request) ||
        request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")) {
      return empty(403);
    }
    let body: string | undefined;
    try { body = writes ? await limitedText(request, 65_536) : undefined; }
    catch { return empty(413); }
    if (writes) {
      try { body = JSON.stringify(/\/human-review$/.test(path) ? humanReviewJSONCommand(body ?? "") : /\/case-binding$/.test(path) ? bindCaseJSONCommand(body ?? "") : command(path, JSON.parse(body ?? ""))); }
      catch { return NextResponse.json({ detail: "Check the entered details." }, { status: 422, headers: { "Cache-Control": "no-store" } }); }
    }
    stage = "backend_configuration";
    const base = new URL(process.env.BACKEND_URL ?? "http://127.0.0.1:8000");
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password ||
        base.pathname !== "/" || base.search || base.hash) throw new Error("Backend unavailable");
    if (process.env.NODE_ENV === "production" && base.protocol !== "https:" &&
        !(base.hostname === "api" && process.env.BACKEND_PRIVATE_NETWORK === "1")) {
      throw new Error("Backend unavailable");
    }
    stage = "session_verification";
    const token = await accessToken();
    stage = "gateway_configuration";
    const gatewayKey = process.env.BACKEND_GATEWAY_TOKEN ?? "";
    if (process.env.NODE_ENV === "production" && gatewayKey.length < 32) {
      throw new Error("Backend unavailable");
    }
    if (!token) return NextResponse.json(
      { detail: "Sign in to access this case." }, { status: 401, headers: { "Cache-Control": "no-store" } });
    let upstreamPath = path;
    if (path === "consent" || path === "profile-memory") {
      stage = "identity_request";
      const identity = await fetch(new URL("/v1/me", base), {
        cache: "no-store", redirect: "error", signal: upstreamSignal(10_000),
        headers: { Authorization: `Bearer ${token}`, ...(gatewayKey ? { "X-Assurely-Gateway-Key": gatewayKey } : {}) },
      });
      if (!identity.ok) { await identity.body?.cancel(); return empty([401, 403].includes(identity.status) ? identity.status : 503); }
      const owner = identifier(object(JSON.parse(await limitedText(identity, 16_384))).user_id);
      if (path === "consent") body = JSON.stringify({ ...JSON.parse(body!), user_id: owner });
      else { upstreamPath = `profile-memory/${owner}`; body = undefined; }
    }
    stage = "upstream_cancellation";
    const signal = upstreamSignal(120_000);
    stage = "upstream_request";
    const upstream = await fetch(new URL(`/v1/${upstreamPath}`, base), {
      method: request.method, body, cache: "no-store", redirect: "error",
      signal, headers: {
        "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(gatewayKey ? { "X-Assurely-Gateway-Key": gatewayKey } : {}),
      },
    });
    if (!upstream.ok) {
      const payload = await safeUpstreamError(upstream);
      const retry = Number(upstream.headers.get("retry-after"));
      return NextResponse.json(payload, { status: upstream.status, headers: {
        "Cache-Control": "no-store", ...(upstream.status === 429 && upstream.headers.has("retry-after") && Number.isFinite(retry) && retry >= 0 ? { "Retry-After": String(Math.min(Math.ceil(retry), 3600)) } : {}),
      } });
    }
    stage = "upstream_response";
    const data = await limitedText(upstream, 2_000_000);
    if (upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new Error("Invalid service response");
    try { object(JSON.parse(data)); } catch { throw new Error("Invalid service response"); }
    return new Response(data, { status: upstream.status, headers: {
      "Content-Type": "application/json", "Cache-Control": "no-store",
    } });
  } catch (error) {
    // Log only a fixed stage and error category. Never log tokens, request bodies,
    // URLs containing case identifiers or raw provider error messages.
    const category = error instanceof Error ? error.name :
      (error && typeof error === "object" && "name" in error && typeof error.name === "string" ? error.name : "UnknownError");
    if (category === "AbortError" && request.signal?.aborted) {
      return NextResponse.json({ detail: "The service is unavailable. Please refresh the case status before retrying." },
        { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    const message = error instanceof Error ? error.message : "";
    const reason = /abortsignal|abort signal|signal/i.test(message) ? "signal" :
      /cache/i.test(message) ? "cache" : /fetch|network/i.test(message) ? "transport" : "other";
    const cause = error instanceof Error ? error.cause : undefined;
    const code = cause && typeof cause === "object" && "code" in cause &&
      typeof cause.code === "string" && /^[A-Z0-9_]{1,60}$/.test(cause.code) ? cause.code : undefined;
    const detail = /fetch failed/i.test(message) ? "fetch_failed" :
      /could not resolve|dns|getaddrinfo|enotfound/i.test(message) ? "dns" :
      /connection refused|connect timeout|connection reset/i.test(message) ? "connection" :
      /certificate|tls|ssl/i.test(message) ? "tls" :
      /unsupported|not implemented/i.test(message) ? "unsupported" : "other";
    console.warn("Assurely backend gateway unavailable", { stage, error: category, reason, detail, code });
    return NextResponse.json({ detail: "The service is unavailable. Please refresh the case status before retrying." },
      { status: 503, headers: { "Cache-Control": "no-store" } });
  } finally { stopTimeout?.(); }
}

export { handle as GET, handle as POST, handle as DELETE };
