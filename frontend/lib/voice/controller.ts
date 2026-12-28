/** Browser media only. This controller has no dispatch, settlement or provider-end authority. */
export type MediaState = "idle" | "connecting" | "connected" | "reconnecting" | "disconnected" | "blocked";
export type MediaSnapshot = Readonly<{ state: MediaState; microphone: boolean; microphoneActivity: boolean; remoteSpeaking: boolean; playbackBlocked: boolean; quality: string; message: string }>;
export type VoiceConnection = Readonly<{ sessionId: string; roomName: string; url: string; token: string; expiresAt: number; synthetic: true }>;
export type VoiceConsent = Readonly<{ aiDisclosureAccepted: boolean; microphone: boolean; vendorProcessing: boolean }>;
export type AuthorizationReceipt = Readonly<{ sessionId: string; roomName: string; allowed: boolean; expiresAt: number }>;
type MediaRoomEvent = "connected" | "reconnecting" | "disconnected" | "playback-blocked" | "quality" | "remote-activity" | "microphone-activity" | "microphone-lost";
export interface MediaRoom {
  connect(url: string, token: string): Promise<void>;
  disconnect(): Promise<void>;
  microphone(enabled: boolean): Promise<void>;
  startAudio(): Promise<void>;
  subscribe(listener: (event: MediaRoomEvent, value?: string) => void): () => void;
}
export interface VoiceMediaDependencies {
  createRoom(): MediaRoom;
  /** Must recheck the same authenticated session and current consent on the server. No new dispatch. */
  authorize(sessionId: string): Promise<AuthorizationReceipt>;
  now?: () => number;
  schedule?: (callback: () => void) => () => void;
}
const initial: MediaSnapshot = { state: "idle", microphone: false, microphoneActivity: false, remoteSpeaking: false, playbackBlocked: false, quality: "unknown", message: "Audio is not connected." };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Keep in sync with MANAGED_RTC_HOSTS on the backend.
const hosts = new Set([
  "server.vaanivoice.ai", "rtc.vaanivoice.ai", "livekit.vaanivoice.ai", "livekit.vaaniresearch.com",
]);
export function validateConnection(value: VoiceConnection, now: number): void {
  const url = new URL(value.url);
  if (!uuid.test(value.sessionId) || !/^[A-Za-z0-9_-]{1,200}$/.test(value.roomName) || value.synthetic !== true ||
      url.protocol !== "wss:" || !hosts.has(url.hostname) || url.port || url.username || url.password || url.search || url.hash ||
      typeof value.token !== "string" || value.token.length < 20 || value.token.length > 8192 || /\s/.test(value.token) ||
      !Number.isFinite(value.expiresAt) || value.expiresAt <= now || value.expiresAt > now + 300_000) {
    throw new Error("Connection material is unavailable or expired.");
  }
}
function hasConsent(consent: VoiceConsent): boolean {
  return consent.aiDisclosureAccepted === true && consent.microphone === true && consent.vendorProcessing === true;
}
function bounded<T>(operation: Promise<T>, milliseconds = 8000): Promise<T> {
  let timeout: ReturnType<typeof setTimeout>;
  return Promise.race([operation, new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      const error = new Error("Operation timed out.");
      error.name = "TimeoutError";
      reject(error);
    }, milliseconds);
  })]).finally(() => clearTimeout(timeout));
}

function microphoneFailure(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  switch (name) {
    case "NotAllowedError": return "Chrome denied microphone access. Allow the site microphone and try again.";
    case "NotFoundError": return "Chrome found no microphone. Select an input device and try again.";
    case "NotReadableError": return "Chrome could not open your microphone. Check the selected device and other audio apps.";
    case "TimeoutError": return "Microphone publishing timed out. Enable it again if the call is still open.";
    case "PublishTrackError": return "The voice server did not accept the microphone track. Try enabling it again.";
    case "MicrophonePublicationError": return "The microphone track was not confirmed live. Try enabling it again.";
    default: return "Microphone capture or publishing failed. Check the device and try enabling it again.";
  }
}
export class VoiceMediaController {
  private transportConnected = false;
  private transportRevision = 0;
  private snapshot: MediaSnapshot = initial;
  private listeners = new Set<() => void>();
  private room: MediaRoom | null = null;
  private connection: VoiceConnection | null = null;
  private consent = false;
  private generation = 0;
  private cancelEvents?: () => void;
  private cancelHeartbeat?: () => void;
  private checking = false;
  private microphoneBusy = false;
  constructor(private dependencies: VoiceMediaDependencies) {}
  getSnapshot = (): MediaSnapshot => this.snapshot;
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  private update(patch: Partial<MediaSnapshot>) { this.snapshot = { ...this.snapshot, ...patch }; this.listeners.forEach(listener => listener()); }
  private now() { return this.dependencies.now?.() ?? Date.now(); }
  private async authorized(connection: VoiceConnection): Promise<boolean> {
    // Connection material expires independently of the running session. Each
    // operation needs a fresh, bounded server authorization for this same room.
    if (!this.consent) return false;
    const requestedAt = this.now();
    const receipt = await bounded(this.dependencies.authorize(connection.sessionId));
    return receipt.allowed === true && receipt.sessionId === connection.sessionId && receipt.roomName === connection.roomName && Number.isFinite(receipt.expiresAt) && receipt.expiresAt > this.now() && receipt.expiresAt <= requestedAt + 300_000;
  }
  async connect(connection: VoiceConnection, consent: VoiceConsent): Promise<void> {
    if (this.room || ["connecting", "connected", "reconnecting"].includes(this.snapshot.state)) return;
    const generation = ++this.generation;
    try {
      validateConnection(connection, this.now());
      if (!hasConsent(consent)) throw new Error("Consent required.");
      this.consent = true;
      this.update({ ...initial, state: "connecting", message: "Checking this synthetic session before audio connection." });
      if (!await this.authorized(connection)) throw new Error("Authorization unavailable.");
      if (generation !== this.generation) return;
      validateConnection(connection, this.now());
      const room = this.dependencies.createRoom();
      this.room = room; this.connection = connection;
      this.cancelEvents = room.subscribe((event, value) => {
        if (generation !== this.generation) return;
        if (event === "disconnected") void this.detach("disconnected", "Browser audio disconnected. Provider status and reserved usage require server confirmation.");
        if (event === "reconnecting") {
          this.transportConnected = false;
          ++this.transportRevision;
          this.update({ state: "reconnecting", remoteSpeaking: false, microphone: false, microphoneActivity: false, message: "Reconnecting to the same session. Microphone remains muted." });
          void room.microphone(false).catch(() => { if (generation === this.generation) return this.detach("blocked", "Microphone state could not be confirmed."); });
        }
        if (event === "connected") { this.transportConnected = true; void this.checkAuthorization(); }
        if (event === "microphone-activity" && this.snapshot.microphone && !this.snapshot.microphoneActivity) {
          this.update({ microphoneActivity: true });
        }
        if (event === "microphone-lost" && this.snapshot.state === "connected") {
          ++this.transportRevision;
          this.update({ microphone: false, microphoneActivity: false, message: "Microphone connection was interrupted. Enable it again when ready." });
        }
        if (event === "playback-blocked") this.update({ playbackBlocked: true, remoteSpeaking: false });
        if (event === "remote-activity" && this.snapshot.state !== "reconnecting") {
          const remoteSpeaking = value === "speaking" && !this.snapshot.playbackBlocked;
          if (remoteSpeaking !== this.snapshot.remoteSpeaking) this.update({ remoteSpeaking });
        }
        if (event === "quality") this.update({ quality: ["excellent", "good", "poor", "lost"].includes(value ?? "") ? value! : "unknown" });
      });
      const connectingRevision = this.transportRevision;
      await bounded(room.connect(connection.url, connection.token).then(async () => {
        if (generation !== this.generation) await room.disconnect().catch(() => {});
      }));
      if (generation !== this.generation) { await room.disconnect().catch(() => {}); return; }
      if (connectingRevision === this.transportRevision) this.transportConnected = true;
      if (!await this.authorized(connection)) throw new Error("Authorization expired.");
      if (generation !== this.generation) { await room.disconnect().catch(() => {}); return; }
      if (this.transportConnected) this.update({ state: "connected", microphone: false, message: "Synthetic AI audio connected. Enable your microphone when ready." });
      const schedule = this.dependencies.schedule ?? (callback => { const timer = setInterval(callback, 5000); return () => clearInterval(timer); });
      this.cancelHeartbeat = schedule(() => { void this.checkAuthorization(); });
    } catch { if (generation === this.generation) await this.detach("blocked", "Audio could not connect securely. Check consent and session authorization."); }
  }
  /** Called by a timer and SDK reconnect events; never dispatches a replacement call. */
  async checkAuthorization(): Promise<void> {
    if (this.checking || !this.connection || !this.room) return;
    this.checking = true;
    const generation = this.generation;
    try {
      if (!await this.authorized(this.connection)) throw new Error("Authorization unavailable.");
      if (generation === this.generation && this.transportConnected && this.snapshot.state === "reconnecting") this.update({ state: "connected", message: "Same session reconnected. Microphone is muted; enable it to resume." });
    } catch { if (generation === this.generation) await this.detach("blocked", "Session authorization could not be confirmed. Audio disconnected; provider status remains pending."); }
    finally { this.checking = false; }
  }
  async setMicrophone(enabled: boolean): Promise<void> {
    if (this.microphoneBusy || !this.room || !this.connection || !this.transportConnected || this.snapshot.state !== "connected") return;
    this.microphoneBusy = true;
    const room = this.room; const generation = this.generation;
    const transportRevision = this.transportRevision;
    let authorizationConfirmed = !enabled;
    try {
      if (enabled && !await this.authorized(this.connection)) throw new Error("Consent unavailable.");
      authorizationConfirmed = true;
      if (generation !== this.generation || transportRevision !== this.transportRevision || !this.transportConnected) return;
      await bounded(room.microphone(enabled).then(async () => {
        if (generation !== this.generation || transportRevision !== this.transportRevision || !this.transportConnected) await room.microphone(false).catch(() => {});
      }), enabled ? 18000 : 8000);
      if (generation !== this.generation || transportRevision !== this.transportRevision || !this.transportConnected) { await room.microphone(false).catch(() => {}); return; }
      this.update({ microphone: enabled, microphoneActivity: false, message: enabled ? "Microphone is live in this call." : "Microphone is muted." });
    } catch (error) {
      if (generation === this.generation && transportRevision === this.transportRevision) {
        if (!enabled || !authorizationConfirmed) {
          await this.detach("blocked", "Microphone authorization or mute could not be confirmed. Browser audio disconnected.");
          return;
        }
        if (error instanceof Error && error.name === "TimeoutError") {
          await this.detach("blocked", "Microphone publishing timed out. Refresh to confirm the call status before reconnecting.");
          return;
        }
        // A failed local capture must not disconnect an otherwise authorized
        // call if mute can be confirmed. Fence any late publication first.
        const recoveryRevision = ++this.transportRevision;
        try {
          await bounded(room.microphone(false), 3000);
          if (generation === this.generation && recoveryRevision === this.transportRevision && this.transportConnected) {
            this.update({ microphone: false, microphoneActivity: false, message: microphoneFailure(error) });
          }
        } catch {
          if (generation === this.generation && recoveryRevision === this.transportRevision) {
            await this.detach("blocked", "Microphone state could not be confirmed. Browser audio disconnected.");
          }
        }
      }
    } finally { this.microphoneBusy = false; }
  }
  async enablePlayback(): Promise<void> {
    const room = this.room; const generation = this.generation;
    if (!room) return;
    try { await bounded(room.startAudio()); if (generation === this.generation) this.update({ playbackBlocked: false }); }
    catch { if (generation === this.generation) this.update({ playbackBlocked: true, message: "Your browser requires permission to play audio." }); }
  }
  async revokeConsent(): Promise<void> {
    this.consent = false;
    await this.detach("blocked", "Local audio consent withdrawn. Server revocation and provider termination must be confirmed separately.");
  }
  async disconnect(): Promise<void> { await this.detach("disconnected", "Browser audio disconnected. This does not confirm provider termination or release reserved usage."); }
  private async detach(state: MediaState, message: string): Promise<void> {
    this.transportConnected = false;
    ++this.transportRevision;
    ++this.generation;
    this.cancelHeartbeat?.(); this.cancelHeartbeat = undefined;
    this.cancelEvents?.(); this.cancelEvents = undefined;
    const room = this.room; this.room = null; this.connection = null; this.consent = false;
    this.update({ state, microphone: false, microphoneActivity: false, remoteSpeaking: false, playbackBlocked: false, message });
    if (room) {
      await bounded(room.microphone(false), 2000).catch(() => {});
      await bounded(room.disconnect(), 2000).catch(() => {});
    }
  }
}
