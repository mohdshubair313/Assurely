import { ApiError } from "./api-client";
import { validSavedExample, type SavedExample } from "./exploration";

export interface AccountScenarioEntry {
  id: string;
  value: SavedExample;
  updated_at: string;
  expires_at: string;
}

export interface AccountScenarioState {
  revision: number;
  retention_days: number;
  entries: AccountScenarioEntry[];
}

export interface AccountScenarioMutationResult {
  replayed: boolean;
  revision: number;
  retention_days: number;
  receipt: { request_key: string; resulting_revision: number };
  entries: AccountScenarioEntry[] | null;
}

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function decodeEntry(raw: unknown): AccountScenarioEntry {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid scenario history entry.");
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== "string" ||
    !UUID_RE.test(obj.id) ||
    typeof obj.updated_at !== "string" ||
    typeof obj.expires_at !== "string" ||
    !validSavedExample(obj.value)
  ) {
    throw new Error("Invalid scenario history entry.");
  }
  return {
    id: obj.id,
    value: obj.value,
    updated_at: obj.updated_at,
    expires_at: obj.expires_at,
  };
}

function decodeState(raw: unknown): AccountScenarioState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid scenario history response.");
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.revision !== "number" ||
    !Number.isInteger(obj.revision) ||
    obj.revision < 0 ||
    typeof obj.retention_days !== "number" ||
    !Number.isInteger(obj.retention_days) ||
    obj.retention_days < 1 ||
    !Array.isArray(obj.entries) ||
    obj.entries.length > 10
  ) {
    throw new Error("Invalid scenario history response.");
  }
  return {
    revision: obj.revision,
    retention_days: obj.retention_days,
    entries: obj.entries.map(decodeEntry),
  };
}

function decodeMutationResult(raw: unknown): AccountScenarioMutationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid scenario mutation response.");
  }
  const obj = raw as Record<string, unknown>;
  const receipt = obj.receipt as Record<string, unknown> | undefined;
  if (
    typeof obj.replayed !== "boolean" ||
    typeof obj.revision !== "number" ||
    !Number.isInteger(obj.revision) ||
    obj.revision < 0 ||
    typeof obj.retention_days !== "number" ||
    !Number.isInteger(obj.retention_days) ||
    !receipt ||
    typeof receipt.request_key !== "string" ||
    !UUID_RE.test(receipt.request_key) ||
    typeof receipt.resulting_revision !== "number" ||
    !Number.isInteger(receipt.resulting_revision) ||
    (obj.entries !== null && (!Array.isArray(obj.entries) || obj.entries.length > 10))
  ) {
    throw new Error("Invalid scenario mutation response.");
  }
  return {
    replayed: obj.replayed,
    revision: obj.revision,
    retention_days: obj.retention_days,
    receipt: {
      request_key: receipt.request_key,
      resulting_revision: receipt.resulting_revision,
    },
    entries: obj.entries === null ? null : obj.entries.map(decodeEntry),
  };
}

async function request(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`/api/backend/${path}`, {
    ...init,
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const isJson =
    response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ===
    "application/json";
  let payload: unknown = null;
  if (isJson) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    const detail =
      payload &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      "detail" in payload &&
      typeof payload.detail === "string"
        ? payload.detail
        : response.status === 401
          ? "Sign in to use optional account scenario sync."
          : "Account scenario request could not be completed.";
    const code =
      payload &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      "code" in payload &&
      typeof payload.code === "string"
        ? payload.code
        : null;
    throw new ApiError(detail, response.status, null, code);
  }
  return payload;
}

export async function fetchAccountScenarioHistory(
  signal?: AbortSignal
): Promise<AccountScenarioState> {
  return decodeState(await request("scenario-history", { method: "GET", signal }));
}

export async function upsertAccountScenario(
  params: {
    requestKey: string;
    expectedRevision: number;
    entryId: string;
    value: SavedExample;
  },
  signal?: AbortSignal
): Promise<AccountScenarioMutationResult> {
  return decodeMutationResult(
    await request("scenario-history/mutations", {
      method: "POST",
      signal,
      body: JSON.stringify({
        action: "upsert",
        request_key: params.requestKey,
        expected_revision: params.expectedRevision,
        entry: { id: params.entryId, value: params.value },
      }),
    })
  );
}

export async function deleteAccountScenario(
  params: {
    requestKey: string;
    expectedRevision: number;
    entryId: string;
  },
  signal?: AbortSignal
): Promise<AccountScenarioMutationResult> {
  return decodeMutationResult(
    await request("scenario-history/mutations", {
      method: "POST",
      signal,
      body: JSON.stringify({
        action: "delete",
        request_key: params.requestKey,
        expected_revision: params.expectedRevision,
        entry_id: params.entryId,
      }),
    })
  );
}

export async function deleteAllAccountScenarios(
  signal?: AbortSignal
): Promise<{ revision: number; deleted: number; retention_days: number }> {
  const payload = await request("scenario-history", { method: "DELETE", signal });
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Invalid delete response.");
  }
  const obj = payload as Record<string, unknown>;
  if (
    typeof obj.revision !== "number" ||
    typeof obj.deleted !== "number" ||
    typeof obj.retention_days !== "number"
  ) {
    throw new Error("Invalid delete response.");
  }
  return {
    revision: obj.revision,
    deleted: obj.deleted,
    retention_days: obj.retention_days,
  };
}
