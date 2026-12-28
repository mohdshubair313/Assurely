import { ContractError, identifier, object, text } from "./api-contracts";

export interface PrivateDocument {
  id: string; kind: string; filename: string; state: string; pages: number;
  attempts: number; next_action: string; download_url: string;
}
export interface PrivateMember { id: string; name: string; details: Record<string, unknown> }
export interface PrivatePolicy {
  id: string; name: string; employer: boolean; revision: number;
  product_kind?: "health" | "life"; product_uin?: string; wording_version?: string; selected_option?: string;
  documents: PrivateDocument[]; members: PrivateMember[];
  review: { id: string; state: string } | null;
}

export interface PrivateSource {
  policy_id: string; document_id: string; pdf_page: number; clause: string;
  quote: string; last_verified: string; url: string;
}
export interface PrivateAnswer {
  turn_id: string; policy_id: string; member_id: string; question: string;
  status: "answered" | "needs_input" | "review_required" | "unavailable";
  delivery_hold: boolean; explanation: string; simulated: boolean;
  display_until: string;
  review_reference: string | null;
  supporting_clauses: PrivateSource[];
  missing_inputs: { key: string; label: string; kind: string; categories?: string[]; policy_id?: string }[];
  claims: { text: string; sources: PrivateSource[] }[];
  calculations: { label: string; expression: string; inputs: Record<string, unknown>; result: unknown }[];
}

export function privateAnswer(value: unknown, expectedPolicy: string, expectedMember?: string): PrivateAnswer {
  const data = object(value);
  const status = String(data.status) as PrivateAnswer["status"];
  if (identifier(data.policy_id) !== expectedPolicy ||
      (expectedMember && identifier(data.member_id) !== expectedMember) ||
      !["answered", "needs_input", "review_required", "unavailable"].includes(status) ||
      typeof data.delivery_hold !== "boolean" || data.delivery_hold !== (status !== "answered") ||
      typeof data.simulated !== "boolean" || !Array.isArray(data.missing_inputs) ||
      !Array.isArray(data.claims) || !Array.isArray(data.calculations) || !Array.isArray(data.supporting_clauses)) throw new ContractError();
  const sourceValue = (value: unknown): PrivateSource => {
    const source = object(value), policy = identifier(source.policy_id), document = identifier(source.document_id);
    const verified = String(source.last_verified);
    if (!Number.isInteger(source.pdf_page) || Number(source.pdf_page) < 1 || Number(source.pdf_page) > 100 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(verified) || !Number.isFinite(Date.parse(verified)) ||
        source.url !== `/api/backend/customer-policies/${policy}/documents/${document}/file#page=${source.pdf_page}`) throw new ContractError();
    return { policy_id: policy, document_id: document, pdf_page: Number(source.pdf_page),
      clause: text(source.clause, 200), quote: text(source.quote, 4000), last_verified: verified, url: String(source.url) };
  };
  const claims = status !== "answered" ? [] : data.claims.map(value => {
    const claim = object(value);
    if (!Array.isArray(claim.sources) || !claim.sources.length) throw new ContractError();
    return { text: text(claim.text, 8000), sources: claim.sources.map(sourceValue) };
  });
  if (status === "answered" && !claims.length) throw new ContractError();
  const displayUntil = text(data.display_until, 50), expires = Date.parse(displayUntil);
  if (!Number.isFinite(expires) || expires > Date.now() + 30_000) throw new ContractError();
  return { turn_id: identifier(data.turn_id), policy_id: expectedPolicy,
    member_id: identifier(data.member_id), question: text(data.question, 4000), status,
    delivery_hold: data.delivery_hold, explanation: text(data.explanation, 20_000), simulated: data.simulated,
    display_until: displayUntil,
    review_reference: data.review_reference === null ? null : identifier(data.review_reference),
    supporting_clauses: data.supporting_clauses.map(sourceValue),
    missing_inputs: data.missing_inputs.map(value => { const missing = object(value); return {
      key: text(missing.key, 60), label: text(missing.label, 400), kind: text(missing.kind, 30),
      categories: Array.isArray(missing.categories) ? missing.categories.map(value => text(value, 80)) : undefined,
      policy_id: missing.policy_id === undefined ? undefined : identifier(missing.policy_id),
    }; }), claims,
    calculations: status !== "answered" ? [] : data.calculations.map(value => {
      const calculation = object(value); return { label: text(calculation.label, 200),
        expression: text(calculation.expression, 1000), inputs: object(calculation.inputs), result: calculation.result };
    }) };
}

export async function askPrivateQuestion(policy: string, member: string, body: Record<string, unknown>, signal?: AbortSignal, simulated = false) {
  return privateAnswer(await privateRequest(`customer-policies/${identifier(policy)}/${simulated ? "voice-simulation" : "questions"}`,
    { ...body, member_id: identifier(member) }, signal), policy, member);
}

export async function refreshPrivateAnswer(policy: string, turn: string, signal?: AbortSignal) {
  return privateAnswer(await privateRequest(`customer-policies/${identifier(policy)}/questions/${identifier(turn)}`, undefined, signal), policy);
}

function document(value: unknown, policy: string): PrivateDocument {
  const data = object(value), id = identifier(data.id);
  if (!["wording", "schedule", "cis", "endorsement", "employer", "claim_history"].includes(String(data.kind)) ||
      !["uploaded", "processing", "ready", "failed"].includes(String(data.state)) ||
      !Number.isInteger(data.pages) || !Number.isInteger(data.attempts) ||
      data.download_url !== `/api/backend/customer-policies/${policy}/documents/${id}/file`) throw new ContractError();
  return { id, kind: text(data.kind, 20), filename: text(data.filename, 120), state: text(data.state, 20),
    pages: data.pages as number, attempts: data.attempts as number,
    next_action: typeof data.next_action === "string" ? data.next_action : "",
    download_url: data.download_url as string };
}

export function privatePolicy(value: unknown): PrivatePolicy {
  const data = object(value), id = identifier(data.id);
  if (typeof data.employer !== "boolean" || !Number.isInteger(data.revision) ||
      !Array.isArray(data.documents) || data.documents.length > 20 ||
      !Array.isArray(data.members) || data.members.length > 30) throw new ContractError();
  const review = data.review === null ? null : object(data.review);
  if (data.product_kind !== undefined && !["health", "life"].includes(String(data.product_kind))) throw new ContractError();
  return { id, product_kind: data.product_kind === "life" ? "life" : "health",
    ...(data.product_kind === "life" ? { product_uin: text(data.product_uin, 80), wording_version: text(data.wording_version, 100), selected_option: text(data.selected_option, 150) } : {}), name: text(data.name, 100), employer: data.employer, revision: data.revision as number,
    documents: data.documents.map(value => document(value, id)),
    members: data.members.map(value => { const member = object(value); return {
      id: identifier(member.id), name: text(member.name, 80), details: object(member.details),
    }; }), review: review ? { id: identifier(review.id), state: text(review.state, 20) } : null };
}

export async function privateRequest(path: string, body?: unknown, signal?: AbortSignal, method?: string): Promise<unknown> {
  const response = await fetch(`/api/backend/${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"), cache: "no-store", credentials: "same-origin",
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(45_000)]),
    headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const isJson = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
  let data: unknown = null;
  if (isJson) {
    try { data = await response.json(); } catch { data = null; }
  }
  if (!response.ok) {
    if (data && typeof data === "object" && !Array.isArray(data) && "detail" in data && typeof data.detail === "string" && data.detail.trim()) {
      throw new Error(data.detail);
    }
    const statusMessages: Record<number, string> = {
      401: "Sign in to use private policy documents.",
      403: "You do not have permission for this private-policy action.",
      404: "This private policy or document could not be found.",
      409: "This private policy changed concurrently. Refresh before retrying.",
      413: "This upload is too large. Choose a PDF no larger than 4 MiB.",
      422: "Check the private-policy details and retry.",
      429: "Document processing is busy. Retry shortly.",
      502: "Private policy storage is temporarily unreachable. Retry in a moment.",
      504: "The private-policy request timed out. Refresh before retrying.",
    };
    throw new Error(statusMessages[response.status] ?? "This private-policy request could not be completed. Refresh and try again.");
  }
  if (!isJson || data === null) {
    throw new Error("The private-policy service returned an unexpected response. Refresh and try again.");
  }
  return data;
}

export async function loadPrivatePolicies(signal?: AbortSignal) {
  const data = object(await privateRequest("customer-policies", undefined, signal));
  if (!Array.isArray(data.policies) || data.policies.length > 30) throw new ContractError();
  return data.policies.map(privatePolicy);
}

export async function createPrivatePolicy(name: string, employer: boolean, key: string, signal?: AbortSignal, product?: { product_kind: "life"; product_uin: string; wording_version: string; selected_option: string }) {
  return privatePolicy(await privateRequest("customer-policies", {
    name, employer, request_key: identifier(key), ...product, document_consent_version: product ? "private-life-documents-2026-12-25" : "private-documents-2026-12-02",
  }, signal));
}

export async function loadPrivatePolicy(policy: string, signal?: AbortSignal) {
  const result = privatePolicy(await privateRequest(`customer-policies/${identifier(policy)}`, undefined, signal));
  if (result.id !== policy) throw new ContractError();
  return result;
}

export async function uploadPrivateDocument(policy: string, kind: string, file: File, key: string, signal?: AbortSignal) {
  if (file.size > 4 * 1024 * 1024 || !file.size) throw new Error("Choose a non-empty PDF no larger than 4 MiB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  const data = await privateRequest(`customer-policies/${identifier(policy)}/documents`, {
    request_key: identifier(key), kind, filename: file.name, content_base64: btoa(binary),
  }, signal);
  return document(data, policy);
}

export async function processPrivateDocument(policy: string, id: string, signal?: AbortSignal) {
  return document(await privateRequest(`customer-policies/${identifier(policy)}/documents/${identifier(id)}/process`, {}, signal), policy);
}
