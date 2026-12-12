"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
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
        Sign in to open your voice workspace.
      </p>
    );
  }
  return <VoiceWorkspace key={userId} account={userId} />;
}

function VoiceWorkspace({ account: userId }: { account: string }) {
  const keys = workspaceStorageKeys(userId);
  const storageKey = keys.session;
  const attemptKey = keys.attempt;
  const [lifetime] = useState(() => new WorkspaceLifetime());
  const operation = useRef(false);
  const audioId = useId();
  const [enabled, setEnabled] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [microphone, setMicrophone] = useState(false);
  const [vendor, setVendor] = useState(false);
  const consentReady = accepted && microphone && vendor;
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<DevelopmentSession | null>(null);
  const [connection, setConnection] = useState<VoiceConnection | null>(null);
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
      .then(() => sessionStorage.getItem(storageKey))
      .then(async (saved) => {
        if (!saved || scope.signal.aborted) return;
        const value = await readDevelopment(saved, { signal: scope.signal });
        if (!scope.signal.aborted) setSession(value);
      })
      .catch(() => {
        if (!scope.signal.aborted) {
          setNotice(
            "A previous session could not be recovered. Existing usage remains under server reconciliation."
          );
        }
      });

    return () => {
      scope.abort();
      void controller.disconnect();
    };
  }, [controller, storageKey, lifetime]);

  const sessionId = session?.sessionId;
  useEffect(() => {
    if (!sessionId) return;
    const scope = new AbortController();
    let pending = false;
    const timer = setInterval(() => {
      if (pending) return;
      pending = true;
      void readDevelopment(sessionId, { signal: scope.signal })
        .then((value) => {
          if (scope.signal.aborted) return;
          setSession(value);
          if (["ended", "failed", "expired"].includes(value.state)) {
            sessionStorage.removeItem(attemptKey);
          }
          if (!value.allowed) {
            setConnection(null);
            void controller.disconnect();
          }
        })
        .catch(() => {
          if (!scope.signal.aborted) {
            setSession((previous) => (previous ? { ...previous, allowed: false } : previous));
            setNotice(
              "Session authorization could not be refreshed. Local audio disconnected; server reconciliation remains pending."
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
  }, [sessionId, controller, attemptKey]);

  async function start() {
    if (operation.current || !consentReady || !enabled) return;
    operation.current = true;
    setBusy(true);
    const signal = lifetime.signal;
    let checkingMicrophone = true;
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error();
      // Check actual permission before any provider operation; no recording or transmission here.
      await probeMicrophone(signal, () =>
        navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      );
      checkingMicrophone = false;
      await currentStep(signal, () => updateConsent("voice_microphone", "grant", { signal }));
      await currentStep(signal, () =>
        updateConsent("voice_vendor_processing", "grant", { signal })
      );
      const key = sessionStorage.getItem(attemptKey) ?? crypto.randomUUID();
      sessionStorage.setItem(attemptKey, key);
      const value = await currentStep(signal, () => startDevelopment(key, { signal }));
      sessionStorage.setItem(storageKey, value.sessionId);
      setSession(value);
      setNotice(
        "Session intent recorded. Unknown operations retain their reservation; no replacement call is created."
      );
    } catch (error) {
      if (!signal.aborted) {
        if (checkingMicrophone) {
          const name = error instanceof Error ? error.name : "";
          const message = name === "NotAllowedError"
            ? "Chrome blocked microphone capture. Check this site's microphone permission and Windows microphone privacy settings."
            : name === "NotFoundError"
              ? "Chrome found no microphone. Connect one or select an input device in Chrome."
              : name === "NotReadableError"
                ? "Chrome could not open the microphone. Check the selected input device and close apps using it."
                : "Chrome did not confirm microphone capture. Check the address bar for a permission prompt and try again.";
          setNotice(`${message} No voice session was started.`);
          return;
        }
        setNotice(
          "Microphone capture succeeded, but session setup could not be confirmed. Refresh status before retrying."
        );
      }
    } finally {
      operation.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  async function refreshStatus() {
    if (!session || operation.current) return;
    operation.current = true;
    setBusy(true);
    const signal = lifetime.signal;
    try {
      const value = await currentStep(signal, () => readDevelopment(session.sessionId, { signal }));
      setSession(value);
      if (["ended", "failed", "expired"].includes(value.state)) {
        sessionStorage.removeItem(attemptKey);
        setConnection(null);
      }
      setNotice(`Session refreshed: ${value.phase} (${value.state}).`);
    } catch {
      if (!signal.aborted) {
        setNotice("Session status could not be refreshed. Try again shortly.");
      }
    } finally {
      operation.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  async function prepareConnection() {
    if (!session || operation.current || !consentReady) return;
    operation.current = true;
    setBusy(true);
    const signal = lifetime.signal;
    try {
      setConnection(
        await currentStep(signal, () => connectDevelopment(session.sessionId, { signal }))
      );
    } catch {
      if (!signal.aborted) {
        setNotice(
          "Connection could not be confirmed. Refresh this same session; no replacement call was requested."
        );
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
    setConnection(null);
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
      if (session) {
        setSession(
          await currentStep(signal, () => endDevelopment(session.sessionId, { signal }))
        );
      }
      setNotice("Termination requested. Usage can settle after expiry if the provider receipt is missing.");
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

  const open = Boolean(session && ["reserved", "active"].includes(session.state));
  const phaseUnconfirmed = Boolean(
    session && ["start_unknown", "termination_unknown", "awaiting_usage"].includes(session.phase)
  );
  const canPrepareConnection = Boolean(
    open && consentReady && !session?.endRequested && !phaseUnconfirmed
  );

  return (
    <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-6 px-4 py-8 pb-20 sm:px-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info" appearance="soft" size="sm" shape="pill" leading={<RiVoiceprintLine />}>
              Sanjay · AI Voice Development
            </Badge>
            <span className="inline-flex items-center gap-1.5 text-body-xs text-placeholder">
              <StatusBadge variant={enabled ? "success" : "warning"} size="sm" />
              <span>{enabled ? "Development audio enabled" : "Development audio disabled"}</span>
            </span>
          </div>
          <h1 className="mt-2 font-display text-heading-h2 text-strongest">
            AI voice development
          </h1>
          <p className="mt-2 max-w-2xl text-body-sm text-body leading-relaxed">
            This is a disclosed AI service for fictional development conversations. It cannot verify policy facts, approve a report or replace a qualified human. No paid subscription is enabled.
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
          <InlineAlertDescription className="line-clamp-none">{notice}</InlineAlertDescription>
        </InlineAlertContent>
      </InlineAlert>

      {/* Step 1: Consents + Session lifecycle */}
      <section className="rounded-2xl border border-light bg-static p-6 shadow-neutral-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-heading-h5 font-semibold text-strongest">
              1. Permissions &amp; session setup
            </h2>
            <p className="text-body-xs text-placeholder">
              All three permissions are required before a synthetic session starts.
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
                Phase: {session.phase}
              </Badge>
              <Badge variant="neutral" appearance="outline" size="sm" shape="pill">
                Reserved: {session.reservedSeconds}s · Used: {session.consumedSeconds}s
              </Badge>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-light bg-weakest p-4">
          <Field size="md" orientation="horizontal" className="justify-between whitespace-normal">
            <div className="flex flex-col gap-0.5 pr-4">
              <FieldLabel htmlFor="voice-disclosure-switch">Accept AI disclosure</FieldLabel>
              <FieldDescription>
                I understand Sanjay is an AI voice guide for fictional development only.
              </FieldDescription>
            </div>
            <Switch
              id="voice-disclosure-switch"
              variant="primary"
              size="md"
              ioTrigger
              thumbIcon
              disabled={busy || open}
              checked={accepted}
              onCheckedChange={setAccepted}
            />
          </Field>

          <Separator />

          <Field size="md" orientation="horizontal" className="justify-between whitespace-normal">
            <div className="flex flex-col gap-0.5 pr-4">
              <FieldLabel htmlFor="voice-mic-switch">Allow microphone processing</FieldLabel>
              <FieldDescription>
                Checks browser audio permission locally before session dispatch.
              </FieldDescription>
            </div>
            <Switch
              id="voice-mic-switch"
              variant="primary"
              size="md"
              ioTrigger
              thumbIcon
              disabled={busy || open}
              checked={microphone}
              onCheckedChange={setMicrophone}
            />
          </Field>

          <Separator />

          <Field size="md" orientation="horizontal" className="justify-between whitespace-normal">
            <div className="flex flex-col gap-0.5 pr-4">
              <FieldLabel htmlFor="voice-vendor-switch">Allow Vaani vendor processing</FieldLabel>
              <FieldDescription>
                Permits voice transport with Vaani during this synthetic session.
              </FieldDescription>
            </div>
            <Switch
              id="voice-vendor-switch"
              variant="primary"
              size="md"
              ioTrigger
              thumbIcon
              disabled={busy || open}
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
                  <InlineAlertTitle>Provider start or connection unconfirmed</InlineAlertTitle>
                  <InlineAlertDescription className="line-clamp-none">
                    This session is in <code className="font-numeric">start_unknown</code> so no duplicate call is created. Refresh session status or request session close before starting a fresh session.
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
                    Phase is <code className="font-numeric">{session.phase}</code>. Reserved usage stays held until confirmed provider settlement arrives.
                  </InlineAlertDescription>
                </InlineAlertHeading>
              </InlineAlertContent>
            </InlineAlert>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            appearance="solid"
            size="lg"
            loading={busy}
            disabled={!enabled || !consentReady || open}
            onClick={() => void start()}
          >
            <RiMicLine />
            <ButtonLabel>Prepare fictional development session</ButtonLabel>
          </Button>
          <Button
            variant="neutral-light"
            appearance="soft"
            size="md"
            disabled={busy || !canPrepareConnection}
            onClick={() => void prepareConnection()}
          >
            <ButtonLabel>Prepare audio connection</ButtonLabel>
          </Button>
          {session && (
            <Button
              variant="neutral-light"
              appearance="outline"
              size="md"
              disabled={busy}
              onClick={() => void refreshStatus()}
            >
              <RiRefreshLine />
              <ButtonLabel>Refresh status</ButtonLabel>
            </Button>
          )}
          <Button
            variant="danger"
            appearance="outline"
            size="md"
            disabled={busy || !open}
            onClick={() => void finish()}
          >
            <ButtonLabel>Request provider end</ButtonLabel>
          </Button>
          <Button
            variant="danger"
            appearance="ghost"
            size="md"
            disabled={busy || !accepted}
            onClick={() => void finish(true)}
          >
            <ButtonLabel>Withdraw audio consent</ButtonLabel>
          </Button>
        </div>

        {session && (
          <p className="mt-4 text-body-xs text-placeholder" aria-live="polite">
            Session: <span className="font-numeric text-strongest">{session.phase}</span> · Reserved:{" "}
            <span className="font-numeric">{session.reservedSeconds}</span> seconds · Settled usage:{" "}
            <span className="font-numeric">{session.consumedSeconds}</span> seconds.
          </p>
        )}
      </section>

      {userId && (
        <ReportSpeechConsent
          key={userId}
          account={userId}
          active={open}
          disabled={busy}
          onStop={() => finish()}
        />
      )}

      <div id={audioId} />

      <VoiceAudioControls
        controller={controller}
        connection={connection}
        consent={{
          aiDisclosureAccepted: accepted,
          microphone,
          vendorProcessing: vendor,
        }}
      />

      <p className="text-body-xs text-placeholder">
        A dashboard connection error alone does not identify a wrong token. The server also requires an authorized call binding, current consent and development gates.
      </p>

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
