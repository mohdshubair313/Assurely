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

async function withMicrophone<T>(
  signal: AbortSignal,
  getMedia: () => Promise<MediaStream>,
  inspect: (stream: MediaStream) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  requireCurrent(signal);
  let finished = false;
  let captured: MediaStream | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  // getUserMedia cannot be cancelled. Even a permission granted after timeout
  // must close its tracks, without advancing to consent recording or dispatch.
  try {
    const stream = await Promise.race([getMedia().then(stream => {
      if (finished) {
        stream.getTracks().forEach(track => track.stop());
        throw new DOMException("Aborted", "AbortError");
      }
      captured = stream;
      return stream;
    }), new Promise<never>((_, reject) => {
      abort = () => reject(new DOMException("Aborted", "AbortError"));
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      timer = setTimeout(() => reject(new Error("Microphone permission was not confirmed. Check your browser permission and try again.")), timeoutMs);
    })]);
    requireCurrent(signal);
    clearTimeout(timer);
    const result = await inspect(stream);
    requireCurrent(signal);
    return result;
  } finally {
    finished = true;
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
    captured?.getTracks().forEach(track => track.stop());
  }
}

/** Confirm browser permission and immediately release the temporary input. */
export function probeMicrophone(signal: AbortSignal, getMedia: () => Promise<MediaStream>, timeoutMs = 20_000) {
  return withMicrophone(signal, getMedia, async () => {}, timeoutMs);
}

/** Check local signal energy without connecting the analyser to output or saving samples. */
export async function checkMicrophoneInput(
  signal: AbortSignal,
  getMedia: () => Promise<MediaStream>,
  audio: AudioContext,
  sampleMs = 3_500,
  timeoutMs = 20_000,
): Promise<boolean> {
  try {
    requireCurrent(signal);
    if (audio.state === "suspended") void audio.resume().catch(() => {});
    return await withMicrophone(signal, getMedia, async stream => {
      const source = audio.createMediaStreamSource(stream);
      const analyser = audio.createAnalyser();
      const samples = new Float32Array(analyser.fftSize);
      source.connect(analyser);
      try {
        return await new Promise<boolean>((resolve, reject) => {
          const complete = (detected: boolean) => { cleanup(); resolve(detected); };
          const failed = (error: unknown) => { cleanup(); reject(error); };
          const onAbort = () => failed(new DOMException("Aborted", "AbortError"));
          const measure = setInterval(() => {
            if (audio.state !== "running") return;
            try {
              analyser.getFloatTimeDomainData(samples);
              const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
              if (power >= 0.012 ** 2) complete(true);
            } catch (error) {
              failed(error);
            }
          }, 60);
          const expiry = setTimeout(() => {
            if (audio.state === "running") complete(false);
            else failed(new Error("Microphone input check was unavailable."));
          }, sampleMs);
          function cleanup() {
            clearInterval(measure);
            clearTimeout(expiry);
            signal.removeEventListener("abort", onAbort);
          }
          signal.addEventListener("abort", onAbort, { once: true });
          if (signal.aborted) onAbort();
        });
      } finally {
        source.disconnect();
      }
    }, timeoutMs);
  } finally {
    if (audio.state !== "closed") void audio.close().catch(() => {});
  }
}

/** Check after every awaited side effect so a replaced account cannot advance a chain. */
export async function currentStep<T>(signal: AbortSignal, action: () => Promise<T>): Promise<T> {
  requireCurrent(signal);
  const result = await action();
  requireCurrent(signal);
  return result;
}
