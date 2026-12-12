"use client";

import { useEffect, useSyncExternalStore } from "react";
import { RiMicLine, RiMicOffLine, RiVolumeUpLine } from "@create-ui/assets/icons";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { StatusBadge } from "@/components/createui/status-badge";
import { VoiceMediaController, type VoiceConsent } from "@/lib/voice/controller";

/** Staging preparation only: intentionally not mounted on VoiceDemo or any customer route.
 * Parent must obtain authenticated server-owned connection material and record actual audio consent.
 * Disconnect/revoke here stops local media only; parent still owns durable revocation/provider-stop workflow.
 */
export function VoiceAudioControls({
  controller,
  consent,
}: {
  controller: VoiceMediaController;
  consent: VoiceConsent;
}) {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  );
  const consented =
    consent.aiDisclosureAccepted && consent.microphone && consent.vendorProcessing;

  useEffect(() => {
    if (!consented) void controller.revokeConsent();
  }, [controller, consented]);

  useEffect(
    () => () => {
      void controller.disconnect();
    },
    [controller]
  );

  const connecting = state.state === "connecting" || state.state === "reconnecting";
  const connected = state.state === "connected";

  const statusVariant = connected
    ? "success"
    : connecting
    ? "warning"
    : state.state === "blocked"
    ? "danger"
    : "neutral";

  return (
    <section
      className="flex flex-col gap-4 rounded-2xl border border-light bg-static p-6 text-body shadow-neutral-xs"
      aria-label="Synthetic development audio controls"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-heading-h5 font-semibold text-strongest">
            Call audio
          </h2>
          <p className="mt-1 text-body-sm text-body">
            {state.microphone
              ? "Try “How do I find a clause in my policy?”"
              : "Wait for Mic live before speaking. You can mute or enable it here."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-light bg-weakest px-3 py-1 text-body-xs font-medium text-strongest">
            <StatusBadge variant={statusVariant} size="sm" />
            <span className="capitalize">{state.state}</span>
          </span>
          <Badge variant="neutral" appearance="outline" size="sm" shape="pill">
            Network: {state.quality}
          </Badge>
          <Badge
            variant={state.microphone ? "success" : "neutral"}
            appearance="soft"
            size="sm"
            shape="pill"
            leading={state.microphone ? <RiMicLine /> : <RiMicOffLine />}
          >
            {state.microphone ? "Mic live" : "Mic muted"}
          </Badge>
          {state.microphone && (
            <Badge variant={state.microphoneActivity ? "success" : "neutral"} appearance="outline" size="sm" shape="pill" role="status">
              {state.microphoneActivity ? "Mic input detected" : "Waiting for mic input"}
            </Badge>
          )}
        </div>
      </div>

      <p className="rounded-xl border border-light bg-weakest px-4 py-3 text-body-sm text-strongest" role="status" aria-live="polite">
        {state.message}
      </p>

      <div className="flex flex-wrap gap-3">
        <Button
          variant={state.microphone ? "neutral-light" : "primary"}
          appearance={state.microphone ? "outline" : "solid"}
          size="lg"
          disabled={!connected || !consented}
          aria-pressed={state.microphone}
          onClick={() => void controller.setMicrophone(!state.microphone)}
        >
          {state.microphone ? <RiMicOffLine /> : <RiMicLine />}
          <ButtonLabel>{state.microphone ? "Mute microphone" : "Enable microphone"}</ButtonLabel>
        </Button>

        {state.playbackBlocked && (
          <Button
            variant="neutral-light"
            appearance="soft"
            size="lg"
            onClick={() => void controller.enablePlayback()}
          >
            <RiVolumeUpLine />
            <ButtonLabel>Allow audio playback</ButtonLabel>
          </Button>
        )}

        <Button
          variant="danger"
          appearance="outline"
          size="lg"
          disabled={!connected && !connecting}
          onClick={() => void controller.disconnect()}
        >
          <ButtonLabel>Disconnect browser audio</ButtonLabel>
        </Button>
      </div>

      <p className="text-body-xs text-placeholder">
        To close the call with Vaani, use End session.
      </p>
    </section>
  );
}
