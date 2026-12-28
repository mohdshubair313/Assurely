"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@clerk/nextjs";
import { clerkConfigured } from "@/lib/auth-config";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import {
  AlertIcon,
  MicIcon,
  RefreshIcon,
  VoiceWaveIcon,
} from "@/components/brand/AssurelyIcons";
import { Skeleton } from "@/components/ui/Skeleton";
import VoiceOrbGlobe, { type VoiceOrbState } from "./VoiceOrbGlobe";
import VoiceCaseCompanion from "./VoiceCaseCompanion";
import ReportSpeechConsent from "./ReportSpeechConsent";
import VoiceActivityRecap from "./VoiceActivityRecap";
import { Button, ButtonLabel } from "@/components/createui/button";
import {
  InlineAlert,
  InlineAlertContent,
  InlineAlertDescription,
  InlineAlertHeading,
  InlineAlertIcon,
  InlineAlertTitle,
} from "@/components/createui/inline-alert";
import { StatusBadge } from "@/components/createui/status-badge";
import { VoiceAudioControls } from "./VoiceAudioControls";
import { ApiError, updateConsent } from "@/lib/api-client";
import { VoiceMediaController, type MediaRoom, type VoiceConnection } from "@/lib/voice/controller";
import { createLiveKitRoom } from "@/lib/voice/livekit-room";
import {
  availability,
  authorizeDevelopment,
  connectDevelopment,
  endDevelopment,
  readDevelopment,
  startDevelopment,
  type DevelopmentSession,
} from "@/lib/voice/api";
import {
  checkMicrophoneInput,
  currentStep,
  probeMicrophone,
  workspaceStorageKeys,
  WorkspaceLifetime,
} from "@/lib/voice/workspace-lifetime";

type VoiceWindow = Window & {
  __ASSURELY_VOICE_ROOM_FACTORY__?: (element: HTMLElement) => MediaRoom;
};

function ClerkVoiceWorkspace() {
  const { userId, isLoaded } = useAuth();
  if (!isLoaded || !userId) {
    return (
      <div className="mx-auto max-w-[1160px] px-4 py-12 sm:px-6">
        <div
          role="status"
          aria-live="polite"
          aria-busy={!isLoaded}
          className="flex flex-col items-center gap-5 rounded-xl border border-[#b3af8f]/24 bg-[linear-gradient(160deg,#121315_0%,#191b1e_100%)] px-6 py-14 text-center text-[#f2efe6] shadow-sm"
        >
          {!isLoaded ? (
            <>
              <span aria-hidden="true" className="assurely-skeleton-orb" />
              <div className="flex w-full max-w-[260px] flex-col items-center gap-2.5">
                <Skeleton tone="celestial" variant="pill" className="h-4 w-48" />
                <Skeleton tone="celestial" variant="line" className="h-3 w-36" />
              </div>
              <span className="sr-only">Opening your voice workspace.</span>
            </>
          ) : (
            <>
              <AssurelyMark variant="light" size={38} />
              <p className="text-sm text-[#b3c3db]">Sign in to open your voice workspace.</p>
            </>
          )}
        </div>
      </div>
    );
  }
  return <VoiceWorkspace key={userId} account={userId} />;
}

export default function VoiceDevelopment() {
  if (!clerkConfigured) {
    return <VoiceWorkspace key="legacy-oidc" account="legacy-oidc" />;
  }
  return <ClerkVoiceWorkspace />;
}

function isOpen(session: DevelopmentSession | null) {
  return session?.state === "reserved" || session?.state === "active";
}

function canConnect(session: DevelopmentSession) {
  return isOpen(session) && !session.endRequested && session.expiresAt > Date.now() &&
    (session.phase === "ready" || session.phase === "created" || session.phase === "connected");
}

function hasActiveAudio(controller: VoiceMediaController) {
  const { state } = controller.getSnapshot();
  return state === "connected" || state === "connecting" || state === "reconnecting";
}

function orbStatusMeta(orbState: VoiceOrbState): {
  label: string;
  dotClass: string;
  pillClass: string;
} {
  switch (orbState) {
    case "preparing":
      return {
        label: "Checking device",
        dotClass: "bg-[#e7c47e]",
        pillClass: "border-[#e7c47e]/40 bg-[#e7c47e]/14 text-[#fff0cf]",
      };
    case "connecting":
      return {
        label: "Connecting",
        dotClass: "bg-[#78c4ef]",
        pillClass: "border-[#78c4ef]/45 bg-[#0c357b]/80 text-[#e6edfa]",
      };
    case "micActive":
      return {
        label: "Mic input detected",
        dotClass: "bg-[#6daf7b]",
        pillClass: "border-[#6daf7b]/55 bg-[#1b4332]/70 text-[#e6f8ea]",
      };
    case "listening":
      return {
        label: "Mic live",
        dotClass: "bg-[#78c4ef]",
        pillClass: "border-[#78c4ef]/55 bg-[#0e3f78]/80 text-[#fff0cf]",
      };
    case "speaking":
      return {
        label: "Guide speaking",
        dotClass: "bg-[#fff0cf]",
        pillClass: "border-[#e7c47e]/55 bg-[#3b3019]/75 text-[#fff0cf]",
      };
    case "muted":
      return {
        label: "Mic muted",
        dotClass: "bg-[#a0bcde]",
        pillClass: "border-[#a0bcde]/35 bg-[#0c2c62]/75 text-[#d9e3ef]",
      };
    case "error":
      return {
        label: "Attention needed",
        dotClass: "bg-[#d4785e]",
        pillClass: "border-[#d4785e]/55 bg-[#3d2118]/75 text-[#ffd9cc]",
      };
    case "ended":
      return {
        label: "Session closed",
        dotClass: "bg-[#a0bcde]/75",
        pillClass: "border-[#a0bcde]/25 bg-[#0b2345]/80 text-[#b3c3db]",
      };
    default:
      return {
        label: "Ready",
        dotClass: "bg-[#5ba9d8]",
        pillClass: "border-[#78c4ef]/28 bg-[#0c2c62]/75 text-[#e6edfa]",
      };
  }
}

function VoiceWorkspace({ account: userId }: { account: string }) {
  const keys = workspaceStorageKeys(userId);
  const storageKey = keys.session;
  const attemptKey = keys.attempt;
  const [lifetime] = useState(() => new WorkspaceLifetime());
  const operation = useRef(false);
  const cachedConnection = useRef<VoiceConnection | null>(null);
  const audioId = useId();
  const [enabled, setEnabled] = useState(false);
  const [audioConsent, setAudioConsent] = useState<"idle" | "granting" | "granted" | "withdrawing">("idle");
  const consentReady = audioConsent === "granted";
  const revocationPending = audioConsent === "withdrawing";
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    "start" | "mic" | "refresh" | "end" | "withdraw" | null
  >(null);
  const [checkingMic, setCheckingMic] = useState(false);
  const [micCheck, setMicCheck] = useState("");
  const [restoring, setRestoring] = useState(true);
  const [startUnconfirmed, setStartUnconfirmed] = useState(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [session, setSession] = useState<DevelopmentSession | null>(null);
  const [notice, setNotice] = useState("Checking synthetic audio availability.");

  const controller = useMemo(
    () =>
      new VoiceMediaController({
        createRoom: () => {
          const element = document.getElementById(audioId);
          if (!element) throw new Error("Audio surface unavailable");
          const customFactory =
            process.env.NODE_ENV !== "production"
              ? (window as VoiceWindow).__ASSURELY_VOICE_ROOM_FACTORY__
              : undefined;
          return typeof customFactory === "function"
            ? customFactory(element)
            : createLiveKitRoom(element);
        },
        authorize: async (id) => {
          const status = await authorizeDevelopment(id, { signal: lifetime.signal });
          return {
            sessionId: status.sessionId,
            roomName: status.roomName,
            allowed: status.allowed,
            expiresAt: status.expiresAt,
          };
        },
      }),
    [audioId, lifetime]
  );

  const media = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const audioActive = hasActiveAudio(controller);
  const rememberSession = useCallback((value: DevelopmentSession) => {
    sessionStorage.setItem(storageKey, value.sessionId);
    if (!isOpen(value)) {
      sessionStorage.removeItem(attemptKey);
      cachedConnection.current = null;
    }
    setSession(value);
    setStartUnconfirmed(false);
  }, [storageKey, attemptKey]);

  useEffect(() => {
    const scope = lifetime.activate();
    void availability({ signal: scope.signal })
      .then((value) => {
        if (!scope.signal.aborted) {
          setEnabled(value);
          setNotice(
            value
              ? "Development audio is available to this account. Use fictional data only."
              : "Development audio is disabled. No call or payment will be created."
          );
        }
      })
      .catch(() => {
        if (!scope.signal.aborted) {
          setNotice("Availability could not be verified. Audio remains disabled.");
        }
      });

    void Promise.resolve()
      .then(async () => {
        const saved = sessionStorage.getItem(storageKey);
        if (!saved && !scope.signal.aborted) {
          setStartUnconfirmed(Boolean(sessionStorage.getItem(attemptKey)));
        }
        if (!saved || scope.signal.aborted) return;
        const value = await readDevelopment(saved, { signal: scope.signal });
        if (!scope.signal.aborted) rememberSession(value);
      })
      .catch(() => {
        if (!scope.signal.aborted) {
          setRefreshRequired(true);
          setNotice(
            "The previous session could not be recovered. Refresh its status before continuing."
          );
        }
      })
      .finally(() => {
        if (!scope.signal.aborted) setRestoring(false);
      });

    return () => {
      scope.abort();
      void controller.disconnect();
    };
  }, [controller, storageKey, attemptKey, lifetime, rememberSession]);

  const sessionId = session?.sessionId;
  const open = isOpen(session);
  useEffect(() => {
    if (!sessionId || !open || busy) return;
    const scope = new AbortController();
    let pending = false;
    let consecutiveTransientFailures = 0;
    const timer = setInterval(() => {
      if (pending || operation.current) return;
      pending = true;
      void readDevelopment(sessionId, { signal: scope.signal })
        .then((value) => {
          consecutiveTransientFailures = 0;
          if (scope.signal.aborted || operation.current) return;
          rememberSession(value);
          if (!value.allowed && hasActiveAudio(controller)) {
            void controller.disconnect();
          }
        })
        .catch((err: unknown) => {
          if (scope.signal.aborted || operation.current) return;
          const explicitDenial =
            err instanceof ApiError && [401, 403, 404].includes(err.status);
          if (!explicitDenial && consecutiveTransientFailures < 1) {
            consecutiveTransientFailures += 1;
            return;
          }
          setSession((previous) => (previous ? { ...previous, allowed: false } : previous));
          setRefreshRequired(true);
          setNotice(
            "The network interrupted the status check. Refresh this session before reconnecting."
          );
          void controller.disconnect();
        })
        .finally(() => {
          pending = false;
        });
    }, 5000);
    return () => {
      scope.abort();
      clearInterval(timer);
    };
  }, [sessionId, open, busy, controller, rememberSession]);

  async function startAudio() {
    if (operation.current || revocationPending || !enabled || restoring || refreshRequired || audioActive) return;
    const existing = open ? session : null;
    if (existing && !canConnect(existing)) return;
    const startWithMicrophone = !existing && !startUnconfirmed;
    operation.current = true;
    setBusy(true);
    setPendingAction("start");
    const signal = lifetime.signal;
    let stage: "microphone" | "consent" | "start" | "connect" = "microphone";
    try {
      setNotice("Checking microphone access. Chrome may ask you to allow it.");
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error();
      // Check actual permission before any provider operation; no recording or transmission here.
      await probeMicrophone(signal, () =>
        navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      );
      stage = "consent";
      setAudioConsent("granting");
      await currentStep(signal, () => updateConsent("voice_microphone", "grant", { signal }));
      await currentStep(signal, () =>
        updateConsent("voice_vendor_processing", "grant", { signal })
      );
      setAudioConsent("granted");
      let value = existing;
      if (!value) {
        stage = "start";
        setNotice(startUnconfirmed ? "Recovering the previous start request." : "Starting the fictional voice session.");
        const key = sessionStorage.getItem(attemptKey) ?? crypto.randomUUID();
        sessionStorage.setItem(attemptKey, key);
        sessionStorage.removeItem(storageKey);
        setSession(null);
        setStartUnconfirmed(true);
        value = await currentStep(signal, () => startDevelopment(key, { signal }));
        rememberSession(value);
      }
      if (!canConnect(value)) {
        setNotice(isOpen(value)
          ? "The session is waiting for provider confirmation. You can refresh its status or request an end."
          : "The voice session has closed. Start another session when ready.");
        return;
      }

      stage = "connect";
      setNotice(startWithMicrophone
        ? "Connecting to Sanjay. Your microphone will turn on after the connection is ready."
        : "Reconnecting to Sanjay with your microphone muted.");
      const cached = cachedConnection.current;
      const material = cached?.sessionId === value.sessionId && cached.expiresAt > Date.now()
        ? cached
        : await currentStep(signal, () => connectDevelopment(value.sessionId, { signal }));
      cachedConnection.current = material;
      await currentStep(signal, () => controller.connect(material, {
        aiDisclosureAccepted: true,
        microphone: true,
        vendorProcessing: true,
      }));
      const state = controller.getSnapshot().state;
      if (state === "connected") {
        if (startWithMicrophone) {
          await currentStep(signal, () => controller.setMicrophone(true));
        }
        const current = controller.getSnapshot();
        if (current.state === "blocked") {
          setRefreshRequired(true);
          setNotice(current.message);
        } else if (startWithMicrophone && !current.microphone) {
          setNotice(current.message);
        } else {
          setNotice("You can reconnect to this session or request an end while it is open.");
        }
      } else if (state === "reconnecting") {
        setNotice("Reconnecting to the same voice session with your microphone muted.");
      } else {
        setRefreshRequired(true);
        setNotice("Browser audio could not connect. Refresh this session before reconnecting.");
      }
    } catch (error) {
      if (!signal.aborted) {
        if (stage === "microphone") {
          const name = error instanceof Error || error instanceof DOMException ? error.name : "";
          const message = name === "NotAllowedError"
            ? "Chrome blocked microphone capture. Check this site's microphone permission and Windows microphone privacy settings."
            : name === "NotFoundError"
              ? "Chrome found no microphone. Connect one or select an input device in Chrome."
              : name === "NotReadableError"
                ? "Chrome could not open the microphone. Check the selected input device and close apps using it."
                : "Chrome did not confirm microphone capture. Check the address bar for a permission prompt and try again.";
          setNotice(message);
          return;
        }
        if (stage === "connect") {
          setRefreshRequired(true);
          setNotice("Audio connection could not be confirmed. Refresh this session before reconnecting.");
        } else if (stage === "start") {
          setNotice("The start request could not be confirmed. Recover this same request to check its outcome.");
        } else {
          setAudioConsent("idle");
          setNotice("Audio permissions could not be saved. Try again when your connection is stable.");
        }
      }
    } finally {
      operation.current = false;
      if (!signal.aborted) {
        setBusy(false);
        setPendingAction(null);
      }
    }
  }

  async function checkLocalMic() {
    if (operation.current || open || audioActive || restoring) return;
    operation.current = true;
    setBusy(true);
    setPendingAction("mic");
    setCheckingMic(true);
    setMicCheck("Speak for a moment. This check runs only on this device.");
    const signal = lifetime.signal;
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error();
      const detected = await checkMicrophoneInput(signal, () =>
        navigator.mediaDevices.getUserMedia({ audio: true, video: false }), new AudioContext());
      setMicCheck(detected
        ? "Chrome detected sound. You can start a call when ready."
        : "Chrome detected no sound. Check your selected input and try speaking again.");
    } catch (error) {
      if (!signal.aborted) {
        setMicCheck(error instanceof DOMException && error.name === "NotAllowedError"
          ? "Chrome blocked microphone access. Allow it for this site and try again."
          : "Microphone test unavailable. Check the input device and Chrome permissions.");
      }
    } finally {
      operation.current = false;
      if (!signal.aborted) {
        setBusy(false);
        setPendingAction(null);
        setCheckingMic(false);
      }
    }
  }

  async function refreshStatus() {
    if (operation.current || restoring) return;
    operation.current = true;
    setBusy(true);
    setPendingAction("refresh");
    const signal = lifetime.signal;
    try {
      const id = session?.sessionId ?? sessionStorage.getItem(storageKey);
      if (!id) {
        setRefreshRequired(false);
        return;
      }
      const value = await currentStep(signal, () => readDevelopment(id, { signal }));
      rememberSession(value);
      if (!value.allowed && hasActiveAudio(controller)) {
        await currentStep(signal, () => controller.disconnect());
      }
      setRefreshRequired(false);
      setNotice(isOpen(value)
        ? value.endRequested
          ? "End requested. Waiting for provider confirmation."
          : "Session status refreshed."
        : "Session closed. You can start another session when ready.");
    } catch {
      if (!signal.aborted) {
        setNotice("Session status could not be refreshed. Try again shortly.");
      }
    } finally {
      operation.current = false;
      if (!signal.aborted) {
        setBusy(false);
        setPendingAction(null);
      }
    }
  }

  async function finish(revoke = false) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setPendingAction(revoke ? "withdraw" : "end");
    cachedConnection.current = null;
    const signal = lifetime.signal;
    try {
      await currentStep(signal, () => controller.disconnect());
      if (revoke) {
        setAudioConsent("withdrawing");
        await currentStep(signal, () =>
          Promise.all([
            updateConsent("voice_microphone", "revoke", { signal }),
            updateConsent("voice_vendor_processing", "revoke", { signal }),
          ])
        );
        setAudioConsent("idle");
      }
      if (session && isOpen(session)) {
        const value = await currentStep(signal, () => endDevelopment(session.sessionId, { signal }));
        rememberSession(value);
      }
      setNotice(revoke
        ? "Audio permission withdrawn. Any open session will close."
        : "End requested. You can refresh while Assurely waits for provider confirmation.");
    } catch {
      if (!signal.aborted) {
        setNotice(
          "Termination or consent update could not be confirmed. Local audio is disconnected; server recovery must confirm the provider state."
        );
      }
    } finally {
      operation.current = false;
      if (!signal.aborted) {
        setBusy(false);
        setPendingAction(null);
      }
    }
  }

  const phaseUnconfirmed = Boolean(
    session && ["start_unknown", "termination_unknown", "awaiting_usage"].includes(session.phase)
  );
  const unavailableIdle =
    !enabled &&
    !restoring &&
    !open &&
    !audioActive &&
    audioConsent === "idle" &&
    !session &&
    !refreshRequired &&
    !startUnconfirmed;
  const showAudioControls =
    consentReady ||
    Boolean(session) ||
    audioActive ||
    revocationPending ||
    refreshRequired;
  const canStartAudio = enabled && !revocationPending && !restoring && !refreshRequired &&
    (!open || (session !== null && canConnect(session)));
  const startLabel = open
    ? session?.phase === "connected" ? "Allow audio and reconnect" : "Allow audio and connect"
    : startUnconfirmed ? "Allow audio and recover call" : "Allow audio and start call";
  const audioNotice = media.state === "connected"
    ? media.microphone
      ? "Mic live. Ask Sanjay how to find a clause or use the workspace."
      : "Mic muted. Select Enable microphone before speaking."
    : media.state === "reconnecting"
      ? "Reconnecting to the same session. Your microphone is muted."
      : notice;

  const orbState: VoiceOrbState = checkingMic
    ? "preparing"
    : pendingAction === "start" || media.state === "connecting" || media.state === "reconnecting"
      ? "connecting"
      : refreshRequired || (showAudioControls && media.state === "blocked")
        ? "error"
        : media.state === "connected"
          ? media.remoteSpeaking ? "speaking" : media.microphone
            ? media.microphoneActivity
              ? "micActive"
              : "listening"
            : "muted"
          : session && !open
            ? "ended"
            : "idle";

  const orbMeta = unavailableIdle
    ? {
        label: "Audio unavailable",
        dotClass: "bg-[#b3af8f]",
        pillClass: "border-[#b3af8f]/30 bg-[#191b1e]/85 text-[#e6e2d5]",
      }
    : pendingAction === "end"
      ? {
          label: "Ending session",
          dotClass: "bg-[#dfb169]",
          pillClass: "border-[#dfb169]/40 bg-[#22252a]/90 text-[#f7efe0]",
        }
      : pendingAction === "refresh"
        ? {
            label: "Refreshing status",
            dotClass: "bg-[#72bca9]",
            pillClass: "border-[#72bca9]/40 bg-[#22252a]/90 text-[#f7efe0]",
          }
        : pendingAction === "withdraw"
          ? {
              label: "Withdrawing consent",
              dotClass: "bg-[#d4785e]",
              pillClass: "border-[#d4785e]/45 bg-[#3d2118]/75 text-[#ffd9cc]",
            }
          : orbStatusMeta(orbState);
  const usagePct = session && session.reservedSeconds > 0
    ? Math.min(100, Math.round((session.consumedSeconds / session.reservedSeconds) * 100))
    : 0;

  return (
    <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-6 overflow-x-clip px-4 py-6 pb-20 sm:px-6 sm:py-8">
      {/* Warm Charcoal / Obsidian & Antique Gold Voice Studio Stage */}
      <section
        data-voice-stage
        aria-label="Assurely voice guide studio"
        className="relative overflow-hidden rounded-xl border border-[#b3af8f]/24 bg-[#121315] bg-[linear-gradient(160deg,#121315_0%,#191b1e_100%)] p-5 text-[#f2efe6] shadow-sm sm:p-8"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(223,177,105,0.55),transparent)]"
        />

        <div className="relative z-10 flex flex-col gap-4">
          {/* Studio Header */}
          <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-full border border-[#dfb169]/35 bg-[#0d0e10]/70 px-3 py-1 text-xs font-medium text-[#fff0cf]">
                  <AssurelyMark variant="light" size={18} animated />
                  <VoiceWaveIcon size={14} accent="sky" aria-hidden="true" />
                  <span>Internal voice test</span>
                </span>
                <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border border-[#b3af8f]/24 bg-[#0d0e10]/60 px-3 py-1 text-xs text-[#d6d3c7]">
                  <StatusBadge variant={enabled ? "success" : "warning"} size="sm" />
                  <span>{enabled ? "Development audio enabled" : "Development audio disabled"}</span>
                </span>
              </div>
              <h1 className="mt-3 font-display text-[clamp(2rem,4.2vw,3rem)] leading-[1.08] tracking-tight text-[#fff0cf]">
                Talk to Sanjay
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#d9e3ef] sm:text-[15px]">
                Ask how to upload a policy, find a clause or use your workspace.
              </p>
            </div>

          </header>

          {/* Centerpiece Interactive Voice Globe */}
          <div className="flex flex-col items-center justify-center gap-2">
            <VoiceOrbGlobe state={orbState} size={138} />

            <div className="flex max-w-full flex-col items-center gap-2 text-center">
              <div
                className={`inline-flex max-w-full flex-wrap items-center justify-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold tracking-wide backdrop-blur-sm ${orbMeta.pillClass}`}
                aria-live="polite"
              >
                <span className="h-[1px] w-4 bg-[#e7c47e]" aria-hidden="true" />
                <span>{orbMeta.label}</span>
                {session && (
                  <span className="border-l border-current/25 pl-2 font-normal opacity-90">
                    {session.endRequested && open ? "Ending" : session.phase.replaceAll("_", " ")}
                  </span>
                )}
              </div>

            </div>
          </div>

          {/* Live Status Banner */}
          <div
            role="status"
            aria-live="polite"
            className="mx-auto w-full max-w-2xl rounded-xl border border-[#b3af8f]/24 bg-[#0d0e10]/65 px-4 py-3 text-center text-sm leading-relaxed text-[#f2efe6]"
          >
            {audioNotice}
          </div>

          {!audioActive && <p id="voice-start-disclosure" className="mx-auto max-w-lg text-center text-sm text-[#e6edfa]">
            By continuing, you allow microphone access and Vaani to process your speech and play Sanjay’s replies. Sanjay is an AI guide. Use fictional details only.
          </p>}
          <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
            {!audioActive && (
              <Button
                variant="primary"
                appearance="solid"
                size="lg"
                loading={pendingAction === "start"}
                disabled={busy || !canStartAudio}
                data-voice-start
                aria-describedby="voice-start-disclosure"
                onClick={() => void startAudio()}
                className="min-h-11 h-auto max-w-full py-2 bg-[#dfb169] text-[#121315] shadow-[0_10px_28px_rgba(223,177,105,0.22)] hover:bg-[#e9c483] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7efe0] disabled:border disabled:border-[#f7efe0]/18 disabled:bg-[#22252a] disabled:text-[#b7b5aa] disabled:shadow-none"
              >
                <MicIcon size={17} aria-hidden="true" />
                <ButtonLabel className="whitespace-normal text-center">{startLabel}</ButtonLabel>
              </Button>
            )}
            {!open && !audioActive && (
              <Button
                type="button"
                variant="inverse-solid"
                appearance="outline"
                size="lg"
                loading={pendingAction === "mic"}
                disabled={busy || restoring}
                onClick={() => void checkLocalMic()}
                className="min-h-11 h-auto max-w-full py-2 border-[#b3af8f]/40 bg-[#191b1e]/85 text-[#f2efe6] hover:bg-[#22252a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7efe0] disabled:border-[#f7efe0]/18 disabled:text-[#b7b5aa]"
              >
                <ButtonLabel className="whitespace-normal text-center">Test microphone</ButtonLabel>
              </Button>
            )}
            {(session || refreshRequired) && (
              <Button
                variant="inverse-solid"
                appearance="outline"
                size="lg"
                loading={pendingAction === "refresh"}
                disabled={busy || restoring}
                onClick={() => void refreshStatus()}
                className="min-h-11 h-auto max-w-full py-2 border-[#b3af8f]/35 bg-[#191b1e]/85 text-[#f2efe6] hover:bg-[#22252a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7efe0] disabled:border-[#f7efe0]/18 disabled:text-[#b7b5aa]"
              >
                <RefreshIcon size={15} aria-hidden="true" />
                <ButtonLabel className="whitespace-normal text-center">Refresh status</ButtonLabel>
              </Button>
            )}
            {open && (
              <Button
                variant="danger"
                appearance="outline"
                size="lg"
                loading={pendingAction === "end"}
                disabled={busy || Boolean(session?.endRequested)}
                onClick={() => void finish()}
                className="min-h-11 h-auto max-w-full py-2 border-[#d4785e]/60 bg-[#3a2018]/60 text-[#ffd9cc] hover:bg-[#522d22] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7efe0] disabled:border-[#f7efe0]/18 disabled:text-[#c7d1df]"
              >
                <ButtonLabel className="whitespace-normal text-center">End session</ButtonLabel>
              </Button>
            )}
            {(open || startUnconfirmed || audioConsent !== "idle") && <Button
              variant="danger"
              appearance="ghost"
              size="lg"
              loading={pendingAction === "withdraw"}
              disabled={busy || restoring}
              onClick={() => void finish(true)}
              className="min-h-11 h-auto max-w-full py-2 text-[#ffd2c4] hover:bg-[#d4785e]/18 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7efe0] disabled:text-[#c7d1df]"
            >
              <ButtonLabel className="whitespace-normal text-center">{revocationPending ? "Retry consent withdrawal" : "Withdraw audio consent"}</ButtonLabel>
            </Button>}
          </div>

          {!open && micCheck && (
            <p
              className="mx-auto max-w-xl rounded-xl border border-[#dfb169]/28 bg-[#0d0e10]/70 px-3.5 py-2 text-center text-sm text-[#fff0cf]"
              role="status"
            >
              {micCheck}
            </p>
          )}

          {/* Session Time Limit Indicator */}
          {session && (
            <div className="mx-auto flex w-full max-w-xl flex-col gap-2 rounded-xl border border-[#b3af8f]/20 bg-[#0d0e10]/60 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#d6d3c7]" aria-live="polite">
                <span>
                  Session limit: <span className="font-mono font-semibold text-[#fff0cf]">{session.reservedSeconds}</span> seconds from reservation · Settled usage:{" "}
                  <span className="font-mono font-semibold text-[#fff0cf]">{session.consumedSeconds}</span> seconds.
                </span>
                <span className="font-mono text-[#72bca9]">{usagePct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#262930]" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-[linear-gradient(90deg,#72bca9_0%,#dfb169_100%)] transition-[width] duration-300 motion-reduce:transition-none"
                  style={{ width: `${usagePct}%` }}
                />
              </div>
              {open && (
                <p className="text-xs text-[#a0bcde]">
                  Audio access ends automatically when the session expires.
                </p>
              )}
            </div>
          )}

          {/* Hidden/Attached LiveKit Remote Audio Surface */}
          <div id={audioId} />

          {/* Integrated Call Audio Controls (mounted only after consent or active/recovery session so idle states never fire spurious revocation) */}
          {showAudioControls && (
            <VoiceAudioControls
              controller={controller}
              variant="studio"
              consent={{
                aiDisclosureAccepted: consentReady,
                microphone: consentReady,
                vendorProcessing: consentReady,
              }}
            />
          )}
        </div>
      </section>

      {phaseUnconfirmed && <section aria-label="Session recovery">
        {session?.phase === "start_unknown" && (
          <div className="mt-4">
            <InlineAlert variant="warning" appearance="soft" layout="vertical" role="alert">
              <InlineAlertIcon>
                <AlertIcon size={18} aria-hidden="true" />
              </InlineAlertIcon>
              <InlineAlertContent>
                <InlineAlertHeading>
                  <InlineAlertTitle>Waiting for Vaani to confirm this session</InlineAlertTitle>
                  <InlineAlertDescription className="line-clamp-none">
                    Refresh this session to check for an update, or request an end.
                  </InlineAlertDescription>
                </InlineAlertHeading>
              </InlineAlertContent>
            </InlineAlert>
          </div>
        )}

        {(session?.phase === "termination_unknown" || session?.phase === "awaiting_usage") && (
          <div className="mt-4">
            <InlineAlert variant="info" appearance="soft" layout="vertical" role="status">
              <InlineAlertIcon>
                <AlertIcon size={18} aria-hidden="true" />
              </InlineAlertIcon>
              <InlineAlertContent>
                <InlineAlertHeading>
                  <InlineAlertTitle>Provider settlement pending</InlineAlertTitle>
                  <InlineAlertDescription className="line-clamp-none">
                    Session usage stays reserved while Assurely checks for Vaani’s final receipt.
                  </InlineAlertDescription>
                </InlineAlertHeading>
              </InlineAlertContent>
            </InlineAlert>
          </div>
        )}
      </section>}

      <ReportSpeechConsent
        key={userId}
        account={userId}
        active={open}
        disabled={busy}
        onStop={() => finish()}
      />

      {session && userId && (
        <VoiceCaseCompanion
          key={`${userId}:${session.sessionId}`}
          voice={session.sessionId}
          account={userId}
          enabled={Boolean(session.allowed && consentReady && !session.endRequested && !busy)}
        />
      )}

      {session && (
        <VoiceActivityRecap
          key={`${userId}:${session.sessionId}:activity`}
          account={userId}
          voice={session.sessionId}
        />
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-light pt-4 text-xs text-placeholder dark:border-[#a0bcde]/15">
        <span className="inline-flex items-center gap-2">
          <AssurelyMark size={16} variant="mono" />
          <span>Local microphone checks run only in your browser and never store raw audio samples.</span>
        </span>

      </footer>
    </div>
  );
}
