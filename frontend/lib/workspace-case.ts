import { UUID } from "./api-contracts";

export type WorkspaceMode = "pdf" | "ask" | "voice";

export const ACTIVE_CASE_STORAGE_KEY = "assurely:active-case-id";
export const CASE_CHANGE_EVENT = "assurely:case-change";
const ACCOUNT_STORAGE_KEY = "assurely:workspace-account";
let currentAccount = "";
let lastAccount = "";

function browserCaseStorage(): Storage | null {
  try { return typeof window !== "undefined" ? window.sessionStorage : null; }
  catch { return null; }
}

/** Only a verified identity supplied by the account boundary may enable continuity. */
export function setWorkspaceAccount(
  account: string | null,
  storage?: Pick<Storage, "getItem" | "setItem"> | null
): boolean {
  currentAccount = account?.trim() ?? "";
  const changedInMemory = Boolean(currentAccount && lastAccount && lastAccount !== currentAccount);
  if (currentAccount) lastAccount = currentAccount;
  const target = storage ?? browserCaseStorage();
  if (!target || !currentAccount) return changedInMemory;
  try {
    const previous = target.getItem(ACCOUNT_STORAGE_KEY);
    target.setItem(ACCOUNT_STORAGE_KEY, currentAccount);
    // Never migrate the old account-agnostic active case.
    target.setItem(ACTIVE_CASE_STORAGE_KEY, "");
    return changedInMemory || Boolean(previous && previous !== currentAccount);
  } catch { return changedInMemory; }
}

export function workspaceCaseStorageKey(): string | null {
  return currentAccount ? `${ACTIVE_CASE_STORAGE_KEY}:${encodeURIComponent(currentAccount)}` : null;
}

export interface InitialWorkspaceCase {
  sessionId: string;
  mode: WorkspaceMode;
  autoInitialized: boolean;
}

export interface WorkspaceHashNavigation {
  sessionId: string;
  mode: WorkspaceMode;
  changedSession: boolean;
  shouldPreserveHash: boolean;
}

export function normalizeCaseId(value: string | null | undefined): string {
  const cleaned = (value ?? "").trim().toLowerCase();
  return UUID.test(cleaned) ? cleaned : "";
}

export function readStoredWorkspaceCaseId(
  storage?: Pick<Storage, "getItem"> | null
): string {
  const target =
    storage ?? browserCaseStorage();
  const key = workspaceCaseStorageKey();
  if (!target || !key) return "";
  try {
    return normalizeCaseId(target.getItem(key));
  } catch {
    return "";
  }
}

export function writeStoredWorkspaceCaseId(
  value: string,
  storage?: Pick<Storage, "setItem"> | null
): string {
  const normalized = normalizeCaseId(value);
  const target =
    storage ?? browserCaseStorage();
  const key = workspaceCaseStorageKey();
  if (!target || !key) return normalized;
  try {
    target.setItem(key, normalized);
  } catch {
    /* Storage is optional. */
  }
  return normalized;
}

export function announceWorkspaceCaseChange(sessionId: string): string {
  const normalized = writeStoredWorkspaceCaseId(sessionId);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(CASE_CHANGE_EVENT, {
        detail: { sessionId: normalized },
      })
    );
  }
  return normalized;
}

/**
 * Resolves the initial workspace case ID and starting tab from the URL hash.
 * Empty or non-UUID hashes preserve an existing active case from session storage
 * when supplied, or automatically initialize a fresh valid case UUID so
 * first-time visitors never hit a disabled cold-start submit button.
 */
export function resolveInitialWorkspaceCase(
  rawHash: string,
  generateId: () => string,
  storedSessionId?: string
): InitialWorkspaceCase {
  const cleaned = rawHash.replace(/^#/, "").trim();
  if (UUID.test(cleaned)) {
    return {
      sessionId: cleaned.toLowerCase(),
      mode: "ask",
      autoInitialized: false,
    };
  }
  const mode: WorkspaceMode =
    cleaned === "ask" || cleaned === "voice" ? cleaned : "pdf";
  const stored = normalizeCaseId(storedSessionId);
  if (stored) {
    return {
      sessionId: stored,
      mode,
      autoInitialized: false,
    };
  }
  const generated = generateId().trim().toLowerCase();
  if (!UUID.test(generated)) {
    throw new Error("Unable to initialize a valid case identifier.");
  }
  return {
    sessionId: generated,
    mode,
    autoInitialized: true,
  };
}

/**
 * Resolves in-page hash navigation (`#pdf`, `#ask`, `#voice`, or `#<uuid>`)
 * without dropping the currently active case UUID when switching to a mode hash.
 */
export function resolveWorkspaceHashNavigation(
  rawHash: string,
  currentSessionId: string,
  generateId: () => string
): WorkspaceHashNavigation {
  const cleaned = rawHash.replace(/^#/, "").trim();
  const normalizedCurrent = normalizeCaseId(currentSessionId);

  if (UUID.test(cleaned)) {
    const nextId = cleaned.toLowerCase();
    return {
      sessionId: nextId,
      mode: "ask",
      changedSession: nextId !== normalizedCurrent,
      shouldPreserveHash: true,
    };
  }

  const ensureSession = () => {
    if (normalizedCurrent) return normalizedCurrent;
    const generated = generateId().trim().toLowerCase();
    if (!UUID.test(generated)) {
      throw new Error("Unable to initialize a valid case identifier.");
    }
    return generated;
  };

  if (cleaned === "pdf" || cleaned === "ask" || cleaned === "voice") {
    const sessionId = ensureSession();
    return {
      sessionId,
      mode: cleaned,
      changedSession: sessionId !== normalizedCurrent,
      shouldPreserveHash: true,
    };
  }

  const sessionId = ensureSession();
  return {
    sessionId,
    mode: "pdf",
    changedSession: sessionId !== normalizedCurrent,
    shouldPreserveHash: false,
  };
}

/**
 * Extracts and validates a case identifier from raw user input or a pasted
 * workspace/comparison/handoff URL containing a `#<uuid>` fragment.
 */
export function parseWorkspaceCaseInput(
  rawInput: string
): { valid: true; sessionId: string } | { valid: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: "Paste your saved 36-character case ID or workspace link.",
    };
  }
  const hashIndex = trimmed.lastIndexOf("#");
  const candidate =
    hashIndex >= 0 ? trimmed.slice(hashIndex + 1).trim() : trimmed;
  if (!UUID.test(candidate)) {
    return {
      valid: false,
      error:
        "Enter a valid 36-character case ID (or paste the full workspace link containing #...).",
    };
  }
  return { valid: true, sessionId: candidate.toLowerCase() };
}

/**
 * Formats a short, calm case badge label without overwhelming the UI with a
 * full 36-character UUID.
 */
export function formatCaseReference(sessionId: string): string {
  const cleaned = sessionId.trim();
  if (!UUID.test(cleaned)) return "Preparing case";
  return `Case #${cleaned.slice(0, 8).toUpperCase()}`;
}

/**
 * Builds the voice guide destination URL carrying a valid case ID hash when
 * available so the user can bind it inside the voice companion after consent.
 */
export function buildVoiceCaseLink(sessionId: string): string {
  const cleaned = sessionId.trim().toLowerCase();
  return UUID.test(cleaned)
    ? `/voice-development#${cleaned}`
    : "/voice-development";
}
