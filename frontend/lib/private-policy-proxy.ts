import { accessToken, sameOrigin } from "@/lib/server-session";

const uuid = "[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}";
const customerRoutes: [string, RegExp][] = [
  ["GET", /^$/], ["POST", /^$/],
  ["GET", new RegExp(`^${uuid}$`)], ["DELETE", new RegExp(`^${uuid}$`)],
  ["POST", new RegExp(`^${uuid}/(?:documents|members|questions|voice-simulation)$`)],
  ["GET", new RegExp(`^${uuid}/questions(?:/${uuid})?$`)],
  ["GET", new RegExp(`^${uuid}/learning$`)],
  ["POST", new RegExp(`^${uuid}/learning$`)],
  ["POST", new RegExp(`^${uuid}/documents/${uuid}/process$`)],
  ["DELETE", new RegExp(`^${uuid}/documents/${uuid}$`)],
  ["GET", new RegExp(`^${uuid}/documents/${uuid}/file$`)],
];
const reviewerRoutes: [string, RegExp][] = [
  ["GET", /^$/], ["GET", new RegExp(`^${uuid}$`)],
  ["POST", new RegExp(`^${uuid}/(?:claim|decision)$`)],
  ["GET", new RegExp(`^${uuid}/documents/${uuid}/file$`)],
];

async function readBounded(input: Request | Response, limit: number) {
  const reader = input.body?.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  if (!reader) return Buffer.alloc(0);
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > limit) { await reader.cancel(); throw new RangeError("Request exceeds size limit."); }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks);
}

function error(status: number, detail: string) {
  return Response.json({ detail }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function privatePolicyProxy(request: Request, context: { params: Promise<{ path?: string[] }> }, reviewer = false) {
  const path = (await context.params).path?.join("/") ?? "";
  if (!(reviewer ? reviewerRoutes : customerRoutes).some(([method, expression]) => method === request.method && expression.test(path))) {
    return error(404, "This private-policy route is unavailable.");
  }
  const writes = request.method !== "GET";
  if (writes && (!sameOrigin(request) || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")) {
    return error(403, "A same-origin JSON request is required.");
  }
  let stage = "session_verification";
  let timedOut = false;
  let cleanup: (() => void) | undefined;
  try {
    const token = await accessToken();
    if (!token) return error(401, "Sign in to use private policy documents.");
    stage = "backend_configuration";
    const base = new URL(process.env.BACKEND_URL ?? "http://127.0.0.1:8000");
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password ||
        base.pathname !== "/" || base.search || base.hash ||
        (process.env.NODE_ENV === "production" && base.protocol !== "https:" &&
         !(base.hostname === "api" && process.env.BACKEND_PRIVATE_NETWORK === "1"))) throw new Error();
    stage = "gateway_configuration";
    const gateway = process.env.BACKEND_GATEWAY_TOKEN ?? "";
    if (process.env.NODE_ENV === "production" && gateway.length < 32) throw new Error();
    const limit = !reviewer && /\/documents$/.test(path) ? 5_600_000 : 65_536;
    let body: string | undefined;
    if (writes) {
      try { body = (await readBounded(request, limit)).toString("utf8"); }
      catch (failure) {
        if (request.signal.aborted) return error(499, "The request was canceled.");
        if (failure instanceof RangeError) return error(413, "This private-policy request is too large.");
        stage = "request_body";
        throw failure;
      }
      if (request.method !== "DELETE") {
        try { const value: unknown = JSON.parse(body); if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(); }
        catch { return error(422, "Check the private-policy request."); }
      } else body = undefined;
    }
    const namespace = reviewer ? "customer-policy-reviews" : "customer-policies";
    // Bridge Node/Worker signal implementations through a native controller.
    // AbortSignal.any can reject a signal supplied by a different runtime.
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (request.signal.aborted) cancel();
    else request.signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 40_000);
    cleanup = () => { clearTimeout(timer); request.signal.removeEventListener("abort", cancel); };
    stage = "upstream_request";
    const target = new URL(`/v1/${namespace}${path ? `/${path}` : ""}`, base);
    if (!reviewer && request.method === "GET" && path.endsWith("/learning")) {
      const member = new URL(request.url).searchParams.get("member_id");
      if (!member || !new RegExp(`^${uuid}$`).test(member)) return error(422, "Select a covered member.");
      target.searchParams.set("member_id", member);
    }
    const upstream = await fetch(target, {
      method: request.method, body, redirect: "error", cache: "no-store",
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json",
        ...(gateway ? { "X-Assurely-Gateway-Key": gateway } : {}) },
    });
    stage = "upstream_response";
    const bytes = await readBounded(upstream, 5_600_000);
    if (!upstream.ok) {
      let detail = "This private-policy request could not be completed.";
      try { const data = JSON.parse(bytes.toString()); if (typeof data.detail === "string" && data.detail.length <= 220) detail = data.detail; } catch {}
      const response = error(upstream.status, detail);
      const retry = upstream.headers.get("retry-after");
      if (upstream.status === 429 && retry !== null && /^\d{1,5}$/.test(retry)) {
        response.headers.set("Retry-After", String(Math.min(Number(retry), 3600)));
      }
      return response;
    }
    if (path.endsWith("/file")) {
      if (upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/pdf" || bytes.subarray(0, 5).toString() !== "%PDF-") throw new Error();
      return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/pdf",
        "Cache-Control": "private, no-store", "Content-Disposition": 'inline; filename="private-policy.pdf"',
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });
    }
    if (upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new Error();
    JSON.parse(bytes.toString());
    return new Response(new Uint8Array(bytes), { status: upstream.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  } catch (failure) {
    if (request.signal.aborted) return error(499, "The request was canceled.");
    const reason = timedOut ? "timeout" : failure instanceof RangeError ? "response_size" :
      stage === "upstream_request" ? "transport" : stage === "upstream_response" ? "response_format" : "configuration";
    // Fixed categories only: no tokens, content, URLs, IDs or raw exceptions.
    console.warn("Assurely private policy gateway unavailable", { stage, reason });
    return error(503, "Private policy storage is unavailable. Retry after checking the service.");
  } finally { cleanup?.(); }
}
