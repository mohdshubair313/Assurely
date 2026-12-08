import { text } from "../api-contracts";

/** Account-scoped opaque recovery only. Never infer an owner for legacy global keys. */
export function workspaceStorageKeys(account: string) {
  const selected = encodeURIComponent(text(account, 200));
  return { session: `assurely-synthetic-voice-session:${selected}`, attempt: `assurely-synthetic-voice-attempt:${selected}` };
}

export function requireCurrent(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
}

/** Stable owner workspace; effect reactivation also fences React development replays. */
export class WorkspaceLifetime {
  private controller = new AbortController();
  get signal() { return this.controller.signal; }
  activate() {
    this.controller.abort();
    this.controller = new AbortController();
    return this.controller;
  }
}

/** A permission dialog can resolve after unmount. Always close that local probe. */
export async function probeMicrophone(signal: AbortSignal, getMedia: () => Promise<MediaStream>, timeoutMs = 20_000) {
  requireCurrent(signal);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  // getUserMedia cannot be cancelled. Even a permission granted after timeout
  // must close its tracks, without advancing to consent recording or dispatch.
  const media = getMedia().then(stream => {
    stream.getTracks().forEach(track => track.stop());
    requireCurrent(signal);
  });
  try {
    await Promise.race([media, new Promise<never>((_, reject) => {
      abort = () => reject(new DOMException("Aborted", "AbortError"));
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      timer = setTimeout(() => reject(new Error("Microphone permission was not confirmed. Check your browser permission and try again.")), timeoutMs);
    })]);
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
  }
}

/** Check after every awaited side effect so a replaced account cannot advance a chain. */
export async function currentStep<T>(signal: AbortSignal, action: () => Promise<T>): Promise<T> {
  requireCurrent(signal);
  const result = await action();
  requireCurrent(signal);
  return result;
}
