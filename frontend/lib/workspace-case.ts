import { UUID } from "./api-contracts";

export type WorkspaceMode = "pdf" | "ask" | "voice";

export interface InitialWorkspaceCase {
  sessionId: string;
  mode: WorkspaceMode;
  autoInitialized: boolean;
}

/**
 * Resolves the initial workspace case ID and starting tab from the URL hash.
 * Empty or non-UUID hashes automatically initialize a fresh valid case UUID so
 * first-time visitors never hit a disabled cold-start submit button.
 */
export function resolveInitialWorkspaceCase(
  rawHash: string,
  generateId: () => string
): InitialWorkspaceCase {
  const cleaned = rawHash.replace(/^#/, "").trim();
  if (UUID.test(cleaned)) {
    return {
      sessionId: cleaned.toLowerCase(),
      mode: "ask",
      autoInitialized: false,
    };
  }
  const generated = generateId().trim().toLowerCase();
  if (!UUID.test(generated)) {
    throw new Error("Unable to initialize a valid case identifier.");
  }
  const mode: WorkspaceMode =
    cleaned === "ask" || cleaned === "voice" ? cleaned : "pdf";
  return {
    sessionId: generated,
    mode,
    autoInitialized: true,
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
