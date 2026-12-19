"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import {
  RiArrowLeftLine,
  RiErrorWarningLine,
  RiMicLine,
  RiRefreshLine,
  RiShieldCheckLine,
  RiVoiceprintLine,
} from "@create-ui/assets/icons";
import VoiceCaseCompanion from "./VoiceCaseCompanion";
import ReportSpeechConsent from "./ReportSpeechConsent";
import VoiceActivityRecap from "./VoiceActivityRecap";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription, InlineAlertIcon, InlineAlertTitle, InlineAlertHeading } from "@/components/createui/inline-alert";
import { Separator } from "@/components/createui/separator";
import { StatusBadge } from "@/components/createui/status-badge";
import { Switch } from "@/components/createui/switch";
import { VoiceAudioControls } from "./VoiceAudioControls";
import { updateConsent } from "@/lib/api-client";
import { VoiceMediaController, type VoiceConnection } from "@/lib/voice/controller";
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

export default function VoiceDevelopment() {
  const { userId, isLoaded } = useAuth();
  if (!isLoaded || !userId) {
    return (
      <p role="status" className="mx-auto max-w-[1160px] px-6 py-10 text-body-sm text-body">
        {isLoaded ? "Sign in to open your voice workspace." : "Opening your voice workspace."}
      </p>
    );
  }
  return <VoiceWorkspace key={userId} account={userId} />;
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

function VoiceWorkspace({ account: userId }: { account: string }) {
  const keys = workspaceStorageKeys(userId);
  const storageKey = keys.session;
  const attemptKey = keys.attempt;
  const [lifetime] = useState(() => new WorkspaceLifetime());
  const operation = useRef(false);
  const cachedConnection = useRef<VoiceConnection | null>(null);
  const audioId = useId();
  const [enabled, setEnabled] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [microphone, setMicrophone] = useState(false);
  const [vendor, setVendor] = useState(false);
  const consentReady = accepted && microphone && vendor;
  const [busy, setBusy] = useState(false);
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
          return createLiveKitRoom(element);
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
    const timer = setInterval(() => {
      if (pending || operation.current) return;
      pending = true;
      void readDevelopment(sessionId, { signal: scope.signal })
        .then((value) => {
          if (scope.signal.aborted || operation.current) return;
          rememberSession(value);
          if (!value.allowed && hasActiveAudio(controller)) {
            void controller.disconnect();
          }
        })
        .catch(() => {
          if (!scope.signal.aborted && !operation.current) {
            setSession((previous) => (previous ? { ...previous, allowed: false } : previous));
            setRefreshRequired(true);
            setNotice(
              "The network interrupted the status check. Refresh this session before reconnecting."
            );
            void controller.disconnect();
          }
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
    if (operation.current || !consentReady || !enabled || restoring || refreshRequired || audioActive) return;
    const existing = open ? session : null;
    if (existing && !canConnect(existing)) return;
    const startWithMicrophone = !existing && !startUnconfirmed;
    operation.current = true;
    setBusy(true);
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
      await currentStep(signal, () => updateConsent("voice_microphone", "grant", { signal }));
      await currentStep(signal, () =>
        updateConsent("voice_vendor_processing", "grant", { signal })
      );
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
        aiDisclosureAccepted: accepted,
        microphone,
        vendorProcessing: vendor,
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
        } else {
          setNotice(stage === "start"
            ? "The start request could not be confirmed. Recover this same request to check its outcome."
            : "Audio permissions could not be saved. Try again when your connection is stable.");
        }
      }
    } finally {
      operation.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  async function checkLocalMic() {
    if (operation.current || open || audioActive || restoring) return;
    operation.current = true;
    setBusy(true);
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
        setCheckingMic(false);
      }
    }
  }

  async function refreshStatus() {
    if (operation.current || restoring) return;
    operation.current = true;
    setBusy(true);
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
      if (!signal.aborted) setBusy(false);
    }
  }

  async function finish(revoke = false) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    cachedConnection.current = null;
    const signal = lifetime.signal;
    try {
      await currentStep(signal, () => controller.disconnect());
      if (revoke) {
        setAccepted(false);
        setMicrophone(false);
        setVendor(false);
        await currentStep(signal, () =>
          Promise.all([
            updateConsent("voice_microphone", "revoke", { signal }),
            updateConsent("voice_vendor_processing", "revoke", { signal }),
          ])
        );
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
      if (!signal.aborted) setBusy(false);
    }
  }

  const phaseUnconfirmed = Boolean(
    session && ["start_unknown", "termination_unknown", "awaiting_usage"].includes(session.phase)
  );
  const canStartAudio = enabled && consentReady && !restoring && !refreshRequired &&
    (!open || (session !== null && canConnect(session)));
  const startLabel = open
    ? session?.phase === "connected" ? "Reconnect audio" : "Connect audio"
    : startUnconfirmed ? "Recover voice session" : "Start voice session with mic";
  const audioNotice = media.state === "connected"
    ? media.microphone
      ? "Mic live. Ask Sanjay how to find a clause or use the workspace."
      : "Mic muted. Select Enable microphone before speaking."
    : media.state === "reconnecting"
      ? "Reconnecting to the same session. Your microphone is muted."
      : notice;

  return (
    <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-6 px-4 py-8 pb-20 sm:px-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info" appearance="soft" size="sm" shape="pill" leading={<RiVoiceprintLine />}>
              Internal voice test
            </Badge>
            <span className="inline-flex items-center gap-1.5 text-body-xs text-placeholder">
              <StatusBadge variant={enabled ? "success" : "warning"} size="sm" />
              <span>{enabled ? "Development audio enabled" : "Development audio disabled"}</span>
            </span>
          </div>
          <h1 className="mt-2 font-display text-heading-h2 text-strongest">
            Talk to Sanjay
          </h1>
          <p className="mt-2 max-w-2xl text-body-sm text-body leading-relaxed">
            Try Assurely’s AI voice guide with fictional information. Sanjay can help you upload a policy or find the question area. Use the workspace to ask about your coverage.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="neutral-light" appearance="outline" size="md">
            <Link href="/workspace">
              <RiArrowLeftLine />
              <ButtonLabel>Workspace</ButtonLabel>
            </Link>
          </Button>
          <Button asChild variant="neutral-light" appearance="soft" size="md">
            <Link href="/handoff">
              <RiShieldCheckLine />
              <ButtonLabel>Human review status</ButtonLabel>
            </Link>
          </Button>
        </div>
      </header>

      <InlineAlert variant="info" appearance="soft" role="status" aria-live="polite">
        <InlineAlertContent>
          <InlineAlertDescription className="line-clamp-none">{audioNotice}</InlineAlertDescription>
        </InlineAlertContent>
      </InlineAlert>

      <section className="rounded-2xl border border-light bg-static p-6 shadow-neutral-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-heading-h5 font-semibold text-strongest">
              Voice permissions
            </h2>
            <p className="text-body-xs text-placeholder">
              Starting a new call turns on your microphone after Sanjay connects. You can mute it at any time.
            </p>
          </div>
          {session && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={phaseUnconfirmed ? "warning" : "info"}
                appearance="soft"
                size="sm"
                shape="pill"
              >
                {session.endRequested && open ? "Ending" : session.phase.replaceAll("_", " ")}
              </Badge>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-light bg-weakest p-4">
          <Field size="md" orientation="horizontal" className="justify-between whitespace-normal">
            <div className="flex flex-col gap-0.5 pr-4">
              <FieldLabel htmlFor="voice-disclosure-switch">I understand Sanjay is an AI guide</FieldLabel>
              <FieldDescription>
                I’ll use fictional questions and keep personal details out of the conversation.
              </FieldDescription>
            </div>
            <Switch
              id="voice-disclosure-switch"
              variant="primary"
              size="md"
              ioTrigger
              thumbIcon
              disabled={busy || (open && accepted)}
              checked={accepted}
              onCheckedChange={setAccepted}
            />
          </Field>

          <Separator />

          <Field size="md" orientation="horizontal" className="justify-between whitespace-normal">
            <div className="flex flex-col gap-0.5 pr-4">
              <FieldLabel htmlFor="voice-mic-switch">Allow microphone processing</FieldLabel>
              <FieldDescription>
                Assurely checks your device before the call. Reconnecting keeps the microphone muted.
              </FieldDescription>
            </div>
            <Switch
              id="voice-mic-switch"
              variant="primary"
              size="md"
              ioTrigger
              thumbIcon
              disabled={busy || (open && microphone)}
              checked={microphone}
              onCheckedChange={setMicrophone}
            />
          </Field>

          <Separator />

          <Field size="md" orientation="horizontal" className="justify-between whitespace-normal">
            <div className="flex flex-col gap-0.5 pr-4">
              <FieldLabel htmlFor="voice-vendor-switch">Allow Vaani to process call audio</FieldLabel>
              <FieldDescription>
                Vaani transcribes your speech and plays Sanjay’s replies during the call.
              </FieldDescription>
            </div>
            <Switch
              id="voice-vendor-switch"
              variant="primary"
              size="md"
              ioTrigger
              thumbIcon
              disabled={busy || (open && vendor)}
              checked={vendor}
              onCheckedChange={setVendor}
            />
          </Field>
        </div>

        {session?.phase === "start_unknown" && (
          <div className="mt-4">
            <InlineAlert variant="warning" appearance="soft" layout="vertical" role="alert">
              <InlineAlertIcon>
                <RiErrorWarningLine />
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
                <RiErrorWarningLine />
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

        <div className="mt-5 flex flex-wrap items-center gap-3">
          {!audioActive && (
            <Button
              variant="primary"
              appearance="solid"
              size="lg"
              loading={busy && !checkingMic}
              disabled={busy || !canStartAudio}
              onClick={() => void startAudio()}
            >
              <RiMicLine />
              <ButtonLabel>{startLabel}</ButtonLabel>
            </Button>
          )}
          {!open && !audioActive && (
            <Button
              type="button"
              variant="neutral-light"
              appearance="outline"
              size="md"
              loading={checkingMic}
              disabled={busy || restoring}
              onClick={() => void checkLocalMic()}
            >
              <ButtonLabel>Test microphone</ButtonLabel>
            </Button>
          )}
          {(session || refreshRequired) && (
            <Button
              variant="neutral-light"
              appearance="outline"
              size="md"
              disabled={busy || restoring}
              onClick={() => void refreshStatus()}
            >
              <RiRefreshLine />
              <ButtonLabel>Refresh status</ButtonLabel>
            </Button>
          )}
          {open && (
            <Button
              variant="danger"
              appearance="outline"
              size="md"
              disabled={busy || Boolean(session?.endRequested)}
              onClick={() => void finish()}
            >
              <ButtonLabel>End session</ButtonLabel>
            </Button>
          )}
          <Button
            variant="danger"
            appearance="ghost"
            size="md"
            disabled={busy || restoring || (!open && !startUnconfirmed && !consentReady)}
            onClick={() => void finish(true)}
          >
            <ButtonLabel>Withdraw audio consent</ButtonLabel>
          </Button>
        </div>

        {!open && micCheck && <p className="mt-3 text-body-sm text-body" role="status">{micCheck}</p>}
        {session && (
          <p className="mt-4 text-body-xs text-placeholder" aria-live="polite">
            Session limit: <span className="font-numeric">{session.reservedSeconds}</span> seconds from reservation · Settled usage:{" "}
            <span className="font-numeric">{session.consumedSeconds}</span> seconds.
            {open && " Audio access ends automatically when the session expires."}
          </p>
        )}
      </section>

      <div id={audioId} />

      <VoiceAudioControls
        controller={controller}
        consent={{
          aiDisclosureAccepted: accepted,
          microphone,
          vendorProcessing: vendor,
        }}
      />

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
    </div>
  );
}
