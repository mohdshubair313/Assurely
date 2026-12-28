"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  MicIcon,
  MicOffIcon,
  PhoneOffIcon,
  VolumeIcon,
} from "@/components/brand/AssurelyIcons";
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
  variant = "studio",
}: {
  controller: VoiceMediaController;
  consent: VoiceConsent;
  variant?: "studio" | "card";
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
  const studio = variant === "studio";

  const statusVariant = connected
    ? "success"
    : connecting
      ? "warning"
      : state.state === "blocked"
        ? "danger"
        : "neutral";

  return (
    <section
      className={
        studio
          ? "flex flex-col gap-4 rounded-2xl border border-[#78c4ef]/20 bg-[#071e3d]/55 p-4 text-[#e6edfa] backdrop-blur-md sm:p-5"
          : "flex flex-col gap-4 rounded-2xl border border-light bg-static p-6 text-body shadow-neutral-xs"
      }
      aria-label="Synthetic development audio controls"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            className={
              studio
                ? "text-base font-semibold tracking-tight text-[#fff0cf]"
                : "text-heading-h5 font-semibold text-strongest"
            }
          >
            Call audio
          </h2>
          <p
            className={
              studio
                ? "mt-0.5 text-sm leading-relaxed text-[#b3c3db]"
                : "mt-1 text-body-sm text-body"
            }
          >
            {state.microphone
              ? "Try “How do I find a clause in my policy?”"
              : "Wait for Mic live before speaking. You can mute or enable it here."}
          </p>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-2">
          <span
            className={
              studio
                ? "inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#78c4ef]/25 bg-[#0c3377]/70 px-3 py-1 text-xs font-medium text-[#fff0cf]"
                : "inline-flex max-w-full items-center gap-1.5 rounded-full border border-light bg-weakest px-3 py-1 text-body-xs font-medium text-strongest"
            }
          >
            <StatusBadge variant={statusVariant} size="sm" />
            <span className="capitalize">{state.state}</span>
          </span>
          <Badge
            variant="neutral"
            appearance="outline"
            size="sm"
            shape="pill"
            className={studio ? "max-w-full border-[#a0bcde]/30 bg-[#0c2c62]/50 text-[#d9e3ef]" : "max-w-full"}
          >
            Network: {state.quality}
          </Badge>
          {studio ? (
            <span
              className={
                state.microphone
                  ? "inline-flex items-center gap-1.5 rounded-full border border-[#6daf7b]/45 bg-[#1b4332]/55 px-2.5 py-1 text-xs font-medium text-[#d8f3dc]"
                  : "inline-flex items-center gap-1.5 rounded-full border border-[#a0bcde]/25 bg-[#0c2c62]/55 px-2.5 py-1 text-xs font-medium text-[#b3c3db]"
              }
            >
              {state.microphone ? (
                <MicIcon size={13} accent="sky" aria-hidden="true" />
              ) : (
                <MicOffIcon size={13} accent="none" aria-hidden="true" />
              )}
              <span>{state.microphone ? "Mic live" : "Mic muted"}</span>
            </span>
          ) : (
            <Badge
              variant={state.microphone ? "success" : "neutral"}
              appearance="soft"
              size="sm"
              shape="pill"
              leading={
                state.microphone ? (
                  <MicIcon size={13} aria-hidden="true" />
                ) : (
                  <MicOffIcon size={13} aria-hidden="true" />
                )
              }
            >
              {state.microphone ? "Mic live" : "Mic muted"}
            </Badge>
          )}
          {state.microphone && (
            <Badge
              variant={state.microphoneActivity ? "success" : "neutral"}
              appearance="outline"
              size="sm"
              shape="pill"
              role="status"
              className={
                studio
                  ? state.microphoneActivity
                    ? "border-[#e7c47e]/55 bg-[#e7c47e]/15 text-[#fff0cf]"
                    : "border-[#a0bcde]/30 bg-transparent text-[#b3c3db]"
                  : undefined
              }
            >
              {state.microphoneActivity ? "Mic input detected" : "Waiting for mic input"}
            </Badge>
          )}
        </div>
      </div>

      <p
        className={
          studio
            ? "rounded-xl border border-[#a0bcde]/18 bg-[#0b274d]/75 px-3.5 py-2.5 text-sm leading-relaxed text-[#e6edfa]"
            : "rounded-xl border border-light bg-weakest px-4 py-3 text-body-sm text-strongest"
        }
        role="status"
        aria-live="polite"
      >
        {state.message}
      </p>

      <div className="flex flex-wrap gap-2.5">
        <Button
          variant={state.microphone ? "neutral-light" : "primary"}
          appearance={state.microphone ? "outline" : "solid"}
          size="lg"
          disabled={!connected || !consented}
          aria-pressed={state.microphone}
          onClick={() => void controller.setMicrophone(!state.microphone)}
          className={
            studio
              ? state.microphone
                ? "min-h-11 h-auto max-w-full py-2 border-[#e7c47e]/45 bg-[#0c2c62]/70 text-[#fff0cf] hover:bg-[#164781] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff0cf] disabled:border-[#a0bcde]/20 disabled:bg-[#0c2c62]/30 disabled:text-[#8ea4c2]"
                : "min-h-11 h-auto max-w-full py-2 bg-[#5ba9d8] text-[#071e3d] hover:bg-[#78c4ef] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff0cf] disabled:bg-[#164781]/50 disabled:text-[#8ea4c2]"
              : "min-h-11 h-auto max-w-full py-2"
          }
        >
          {state.microphone ? (
            <MicOffIcon size={17} aria-hidden="true" />
          ) : (
            <MicIcon size={17} aria-hidden="true" />
          )}
          <ButtonLabel className="whitespace-normal text-center">{state.microphone ? "Mute microphone" : "Enable microphone"}</ButtonLabel>
        </Button>

        {state.playbackBlocked && (
          <Button
            variant="neutral-light"
            appearance="soft"
            size="lg"
            onClick={() => void controller.enablePlayback()}
            className={
              studio
                ? "min-h-11 h-auto max-w-full py-2 border border-[#e7c47e]/40 bg-[#e7c47e]/15 text-[#fff0cf] hover:bg-[#e7c47e]/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff0cf]"
                : "min-h-11 h-auto max-w-full py-2"
            }
          >
            <VolumeIcon size={17} accent={studio ? "gold" : "none"} aria-hidden="true" />
            <ButtonLabel className="whitespace-normal text-center">Allow audio playback</ButtonLabel>
          </Button>
        )}

        <Button
          variant="danger"
          appearance="outline"
          size="lg"
          disabled={!connected && !connecting}
          onClick={() => void controller.disconnect()}
          className={
            studio
              ? "min-h-11 h-auto max-w-full py-2 border-[#d4785e]/55 bg-[#2e1d17]/50 text-[#ffd2c4] hover:bg-[#492920]/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff0cf] disabled:border-[#a0bcde]/20 disabled:bg-transparent disabled:text-[#8ea4c2]"
              : "min-h-11 h-auto max-w-full py-2"
          }
        >
          <PhoneOffIcon size={16} aria-hidden="true" />
          <ButtonLabel className="whitespace-normal text-center">Disconnect browser audio</ButtonLabel>
        </Button>
      </div>

      <p
        className={
          studio ? "text-xs leading-relaxed text-[#a0bcde]" : "text-body-xs text-placeholder"
        }
      >
        To close the call with Vaani, use End session.
      </p>
    </section>
  );
}
