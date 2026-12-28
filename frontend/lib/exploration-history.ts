import { validComparison, validSavedExample, type SavedExample } from "./exploration";

export const historyBackupLimit = 64 * 1024;
export const historyEntryLimit = 10;
const format = "assurely-fictional-scenarios";

// Copy only supported fields so imported files cannot inject unrelated data.
function copyEntry(entry: SavedExample): SavedExample {
  const s = entry.scenario;
  const c = entry.comparison;
  return {
    label: entry.label,
    scenario: { version: s.version, bill: s.bill, nonPayable: s.nonPayable,
      deductible: s.deductible, copay: s.copay, remaining: s.remaining, premium: s.premium },
    comparison: c && validComparison(c) ? {
      premium: String(Number(c.premium)), nonPayable: String(Number(c.nonPayable)),
      deductible: String(Number(c.deductible)), copay: String(Number(c.copay)),
      remaining: String(Number(c.remaining)),
    } : null,
  };
}

export function encodeHistoryBackup(entries: SavedExample[]): string {
  if (entries.length > historyEntryLimit || entries.some(entry => !validSavedExample(entry))) {
    throw new Error("The saved scenarios could not be exported.");
  }
  const text = JSON.stringify({ format, version: 1, entries: entries.map(copyEntry) }, null, 2);
  if (new TextEncoder().encode(text).byteLength > historyBackupLimit) {
    throw new Error("This backup exceeds the 64 KB limit.");
  }
  return text;
}

export function decodeHistoryBackup(text: string): SavedExample[] {
  if (new TextEncoder().encode(text).byteLength > historyBackupLimit) {
    throw new Error("This backup exceeds the 64 KB limit.");
  }
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error("This backup is not valid JSON."); }
  if (!data || typeof data !== "object" || !("format" in data) || data.format !== format ||
      !("version" in data) || data.version !== 1 || !("entries" in data) ||
      !Array.isArray(data.entries) || data.entries.length > historyEntryLimit ||
      !data.entries.every(validSavedExample)) {
    throw new Error("Choose a valid Assurely fictional scenario backup.");
  }
  return data.entries.map(copyEntry);
}

export function mergeHistory(existing: SavedExample[], incoming: SavedExample[]): SavedExample[] {
  const entries = existing.map(copyEntry);
  const seen = new Set(entries.map(entry => JSON.stringify(entry)));
  for (const entry of incoming.map(copyEntry)) {
    const key = JSON.stringify(entry);
    if (!seen.has(key)) {
      entries.push(entry);
      seen.add(key);
    }
  }
  if (entries.length > historyEntryLimit) {
    throw new Error("This import would exceed 10 saved scenarios. Remove entries first.");
  }
  return entries;
}
