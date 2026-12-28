/** Same-origin transport. No bearer credentials or health details in browser storage. */
import { ContractError, object, identifier, digest, report, messageRequest, messageResponse,
  reportStatusResponse, reviewResponse, consentRequest, decisionRequest, text, type Decoder,
  consentVersion, purposeVersion, scopes, type ConsentScope, type Scenario } from "./api-contracts";
import { humanReviewCommand, humanReviewResponse, type HumanReviewRequest } from "./api-contracts";
export type { HumanReviewRequest } from "./api-contracts";
export type { Citation, Report, SourceReference, MessageResponse, ReportStatus, Review, ConsentScope, Scenario } from "./api-contracts";
export class ApiError extends Error {
  constructor(message: string, public status = 0, public retryAfter: number | null = null, public code: string | null = null) { super(message); }
}
const SAFE_BFF_ERROR_STATUSES = new Set([401, 403, 404, 409, 422, 429, 503]);
const SAFE_BFF_ERROR_DETAILS = new Set([
  "Sign in again to continue with this case.",
  "Sign in again to continue this case.",
  "Sign in again to access this case.",
  "Allow current comparison-processing consent before continuing.",
  "Allow optional account scenario sync before reading or saving.",
  "Saved scenario not found.",
  "Scenario history changed on another device. Refresh before saving.",
  "This scenario request key was used for a different change.",
  "Scenario history is full. Remove a scenario before adding another.",
  "Check the fictional scenario details and try again.",
  "Scenario mutation request is too large.",
  "Account scenario storage is temporarily unavailable.",
  "Your account cannot continue this case.",
  "Your account cannot access this case.",
  "This case could not be found.",
  "No report is recorded for this case yet.",
  "Current report checkpoint is unavailable.",
  "This case is already linked to a different account.",
  "This isolated test case was already processed.",
  "Durable recovery is unavailable in development mode.",
  "Reviewed report release is disabled in development mode.",
  "Report evidence cannot be staged yet. Refresh the case status.",
  "Review and accept the current consent purpose before granting.",
  "Check the question details and try again.",
  "Check the comparison scenario details and try again.",
  "Check the recovery request details and try again.",
  "Check the release request details and try again.",
  "Check the human review request and try again.",
  "Check the advisor decision details and try again.",
  "Check the case binding request and try again.",
  "Case processing runtime is temporarily unavailable. Retry shortly.",
  "Identity storage is unavailable.",
  "Live voice is not configured. The mock prototype is disabled.",
  "Advisor authorization is not configured on the service.",
  "Human review is not configured on the service.",
  "Service diagnostics are temporarily unavailable. Retry shortly.",
]);
export interface RequestOptions { signal?: AbortSignal; method?: "GET" | "POST" | "DELETE" }
export async function api<T>(path: string, decode: Decoder<T>, body?: unknown, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController(), abort = () => controller.abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 125_000);
  try {
    if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const response = await fetch(`/api/backend/${path}`, {
      method: options.method ?? (body === undefined ? "GET" : "POST"), cache: "no-store", credentials: "same-origin",
      signal: controller.signal, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      let safeDetail: string | null = null;
      let safeCode: string | null = null;
      const isJson = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
      if (isJson && SAFE_BFF_ERROR_STATUSES.has(response.status)) {
        try {
          const payload: unknown = await response.json();
          if (payload && typeof payload === "object" && !Array.isArray(payload)) {
            const record = payload as Record<string, unknown>;
            if (typeof record.detail === "string" && SAFE_BFF_ERROR_DETAILS.has(record.detail)) safeDetail = record.detail;
            if (typeof record.code === "string" && /^[a-z0-9_]{1,64}$/.test(record.code)) safeCode = record.code;
          }
        } catch { /* Ignore malformed error bodies and fall back to status copy. */ }
      } else {
        await response.body?.cancel();
      }
      const messages: Record<number, string> = {
        401: "Sign in again to continue with this case.", 403: "Your account cannot perform this action.",
        404: "This case or report could not be found.", 409: "The case or review changed, is still active, or remains held. Refresh its status before retrying.",
        413: "This request is too large. Reduce the details and try again.", 422: "Check the entered details and try again.",
        429: "Too many requests. Wait before trying again.",
      };
      const retry = Number(response.headers.get("retry-after"));
      throw new ApiError(safeDetail ?? messages[response.status] ?? "The service is unavailable. Refresh the case status before retrying.", response.status,
        response.headers.has("retry-after") && Number.isFinite(retry) && retry >= 0 ? retry : null, safeCode);
    }
    if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new ContractError();
    const data: unknown = await response.json();
    if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
    return decode(data);
  } catch (error) {
    if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (error instanceof ApiError || error instanceof ContractError) throw error;
    throw new ApiError("The request could not be confirmed. Refresh the case status before retrying.");
  } finally { clearTimeout(timeout); options.signal?.removeEventListener("abort", abort); }
}
export async function postMessage(session: string, message: string, scenario?: Scenario, options?: RequestOptions) {
  const body = messageRequest({ session_id: session, user_message: message, ...(scenario ? { reviewed_comparison_request: scenario } : {}) });
  const result = await api("message", messageResponse, body, options);
  if (result.session_id !== body.session_id) throw new ContractError(); return result;
}
export function reportStatus(session: string, options?: RequestOptions) { return api(`sessions/${identifier(session)}/report-status`, reportStatusResponse, undefined, options); }
function boundHumanReview(session: string) {
  return (value: unknown): HumanReviewRequest | null => {
    const result = humanReviewResponse(value);
    if (result && result.session_id !== session) throw new ContractError();
    return result;
  };
}
export function getHumanReview(session: string, options?: RequestOptions) {
  const expected = identifier(session);
  return api(`sessions/${expected}/human-review`, boundHumanReview(expected), undefined, options);
}
export function requestHumanReview(session: string, key: string, options?: RequestOptions) {
  const expected = identifier(session), body = humanReviewCommand({ request_key: key });
  return api(`sessions/${expected}/human-review`, value => {
    const result = boundHumanReview(expected)(value);
    if (!result) throw new ContractError();
    return result;
  }, body, options);
}
export function readSession(session: string, options?: RequestOptions) {
  const expected = identifier(session);
  return api(`session/${expected}`, value => {
    const data = object(value);
    if (identifier(data.session_id) !== expected || !["active", "completed"].includes(String(data.status)) || !Array.isArray(data.messages) || !Array.isArray(data.citations)) throw new ContractError();
    return { status: text(data.status, 20) };
  }, undefined, options);
}
export function readReview(reference: string, options?: RequestOptions) {
  const expected = digest(reference);
  return api(`advisor-reviews/${expected}`, value => { const result = reviewResponse(value); if (result.report_digest !== expected) throw new ContractError(); return result; }, undefined, options);
}
export function snapshotReview(session: string, options?: RequestOptions) {
  const id = identifier(session);
  return api(`advisor-reviews/sessions/${id}/snapshot`, value => {
    const data = object(value); if (identifier(data.session_id) !== id || data.customer_delivery_authorized !== false) throw new ContractError(); return { report_digest: digest(data.report_digest) };
  }, {}, options);
}
export function decideReview(reference: string, command: unknown, options?: RequestOptions) {
  const expected = digest(reference), body = decisionRequest(command);
  return api(`advisor-reviews/${expected}/decisions`, value => {
    const data = object(value);
    if (digest(data.report_digest) !== expected || data.action !== body.action || data.revision !== body.expected_revision + 1 || data.customer_delivery_authorized !== false) throw new ContractError();
    identifier(data.event_id); return { revision: data.revision };
  }, body, options);
}
export function releaseReport(session: string, turn: string, reference: string, key: string, options?: RequestOptions) {
  const expected = digest(reference), turnId = identifier(turn);
  return api(`sessions/${identifier(session)}/report-release`, value => {
    const data = object(value), receipt = object(data.release_receipt);
    if (data.delivery_hold !== false || receipt.scope !== "transaction_time_release_decision" || digest(receipt.report_digest) !== expected || identifier(receipt.turn_id) !== turnId) throw new ContractError();
    identifier(receipt.id); identifier(receipt.advisor_event_id); return report(data.output);
  }, { turn_id: turnId, report_digest: expected, request_key: identifier(key) }, options);
}
export function recoverTurn(session: string, turn: string, key: string, options?: RequestOptions) {
  const turnId = identifier(turn);
  return api(`sessions/${identifier(session)}/recover-turn`, value => {
    const data = object(value);
    if (identifier(data.turn_id) !== turnId || data.action !== "interrupted_turn_closed" || data.delivery_hold !== true || data.historical_receipt !== true) throw new ContractError();
    identifier(data.receipt_id); return { closed: true };
  }, { turn_id: turnId, request_key: identifier(key) }, options);
}
export function updateConsent(scope: ConsentScope, action: "grant" | "revoke", options?: RequestOptions) {
  const body = consentRequest({ scope, action, purpose_version: purposeVersion(scope) });
  return api("consent", value => { const data = object(value);
    if (data.scope !== scope || data.status !== (action === "grant" ? "granted" : "revoked")) throw new ContractError();
    identifier(data.user_id); return { status: text(data.status), timestamp: text(data.timestamp, 40) };
  }, body, options);
}
export function deleteProfileMemory(options?: RequestOptions) {
  return api("profile-memory", value => { const data = object(value); identifier(data.user_id);
    if (typeof data.deleted !== "boolean") throw new ContractError(); return { deleted: data.deleted };
  }, {}, { ...options, method: "DELETE" });
}

export function getConsents(options?: RequestOptions) {
  return api("me/consents", value => {
    const data = object(value);
    const required = scopes.filter(scope => scope !== "voice_report_speech" && scope !== "save_scenario_history");
    if (data.purpose_version !== consentVersion || !Array.isArray(data.purposes) || data.purposes.length < required.length || data.purposes.length > scopes.length) throw new ContractError();
    const purposes = data.purposes.map(value => {
      const row = object(value);
      if (!scopes.includes(row.scope as ConsentScope) || typeof row.granted !== "boolean") throw new ContractError();
      return { scope: row.scope as ConsentScope, granted: row.granted, description: text(row.description, 500) };
    });
    if (new Set(purposes.map(row => row.scope)).size !== purposes.length || required.some(scope => !purposes.some(row => row.scope === scope))) throw new ContractError();
    return purposes;
  }, undefined, options);
}

export interface VoiceEntitlement {
  enabled: boolean; provider: string; plan_code: string | null; minutes_remaining: number;
  active_sessions: number; concurrency_limit: number; max_call_seconds: number;
  live_provider_ready: boolean; prototype_label?: string;
}
export interface VoiceSessionResponse {
  session_id: string; state: string; provider: string; language: string;
  reserved_seconds: number; consumed_seconds: number; audio_connected: false;
  elapsed_seconds: number; transcript_persisted: false; ai_disclosure: string;
}
export function getVoiceEntitlement(options?: RequestOptions) {
  return api("voice/entitlement", value => {
    const data = object(value);
    if (typeof data.enabled !== "boolean" || typeof data.live_provider_ready !== "boolean" ||
        [data.minutes_remaining, data.active_sessions, data.concurrency_limit, data.max_call_seconds]
          .some(value => !Number.isSafeInteger(value) || (value as number) < 0) ||
        data.live_provider_ready !== false || (data.enabled && data.provider !== "mock")) throw new ContractError();
    if (data.plan_code !== null && typeof data.plan_code !== "string") throw new ContractError();
    return { enabled: data.enabled, provider: text(data.provider, 30), plan_code: data.plan_code as string | null,
      minutes_remaining: data.minutes_remaining as number, active_sessions: data.active_sessions as number,
      concurrency_limit: data.concurrency_limit as number, max_call_seconds: data.max_call_seconds as number,
      live_provider_ready: data.live_provider_ready,
      ...(typeof data.prototype_label === "string" ? { prototype_label: text(data.prototype_label, 200) } : {}) };
  }, undefined, options);
}
function voiceSession(value: unknown): VoiceSessionResponse {
  const data = object(value);
  if (data.audio_connected !== false || data.transcript_persisted !== false ||
        data.provider !== "mock" || !["reserved", "active", "ended", "expired", "failed"].includes(String(data.state)) ||
        [data.reserved_seconds, data.consumed_seconds, data.elapsed_seconds]
          .some(value => !Number.isSafeInteger(value) || (value as number) < 0) ||
        (data.consumed_seconds as number) > (data.reserved_seconds as number)) throw new ContractError();
  return { session_id: identifier(data.session_id), state: text(data.state, 30), provider: text(data.provider, 30),
    language: text(data.language, 20), reserved_seconds: data.reserved_seconds as number,
    consumed_seconds: data.consumed_seconds as number, elapsed_seconds: data.elapsed_seconds as number,
    audio_connected: false, transcript_persisted: false,
    ai_disclosure: text(data.ai_disclosure, 300) };
}
export function getActiveVoiceSession(options?: RequestOptions) {
  return api("voice/active", value => {
    const data = object(value);
    return data.session === null ? null : voiceSession(data.session);
  }, undefined, options);
}
export function getVoiceSession(sessionId: string, options?: RequestOptions) {
  const id = identifier(sessionId);
  return api(`voice/sessions/${id}`, value => {
    const result = voiceSession(value); if (result.session_id !== id) throw new ContractError(); return result;
  }, undefined, options);
}
export function startVoiceSession(language: "en" | "hi" | "hinglish", idempotencyKey: string, options?: RequestOptions) {
  return api("voice/sessions", voiceSession, { language, idempotency_key: identifier(idempotencyKey) }, options);
}
export function endVoiceSession(sessionId: string, options?: RequestOptions) {
  const id = identifier(sessionId);
  return api(`voice/sessions/${id}/end`, value => {
    const result = voiceSession(value); if (result.session_id !== id) throw new ContractError(); return result;
  }, {}, options);
}
export function sendVoiceDemoPrompt(sessionId: string, prompt: "copay" | "estimate" | "agent_claim" | "human_review", options?: RequestOptions) {
  const id = identifier(sessionId);
  return api(`voice/sessions/${id}/turn`, value => {
    const data = object(value), evidence = data.evidence;
    if (identifier(data.session_id) !== id || data.audio_connected !== false || data.transcript_persisted !== false || !Array.isArray(evidence) || evidence.length !== 1) throw new ContractError();
    const source = object(evidence[0]);
    if (source.synthetic !== true || source.verified !== false) throw new ContractError();
    return { answer: text(data.answer, 1000), source: text(source.source_title, 100) };
  }, { prompt }, options);
}
