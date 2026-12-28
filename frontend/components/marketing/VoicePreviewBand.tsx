"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRightIcon, MicIcon, VoiceWaveIcon } from "@/components/brand/AssurelyIcons";
import { HandLoop } from "@/components/ui/EditorialText";
import VoiceOrbGlobe, { type VoiceOrbState } from "@/components/product/VoiceOrbGlobe";
import styles from "./VoicePreviewBand.module.css";

const STATES: { state: VoiceOrbState; label: string; caption: string }[] = [
  {
    state: "idle",
    label: "Idle",
    caption: "Waiting gently before you grant microphone and session consent.",
  },
  {
    state: "listening",
    label: "Listening",
    caption: "Mic active only after you choose to start a call.",
  },
  {
    state: "speaking",
    label: "Speaking",
    caption: "AI-disclosed guide Sanjay helps orient you through the workspace.",
  },
  {
    state: "muted",
    label: "Muted",
    caption: "One tap keeps your microphone muted while staying in the room.",
  },
];

export default function VoicePreviewBand() {
  const [orbState, setOrbState] = useState<VoiceOrbState>("idle");
  const current = STATES.find((item) => item.state === orbState) ?? STATES[0];

  return (
    <section className={styles.band} aria-labelledby="voice-preview-heading">
      <div className={styles.inner}>
        <div className={styles.copy}>
          <p className={styles.kicker}>
            <span aria-hidden="true" />
            VOICE ORIENTATION GUIDE
          </p>
          <h2 id="voice-preview-heading" className={styles.heading} style={{ color: "#fff0cf" }}>
            Talk through the <HandLoop tone="gold">maze.</HandLoop>
            <br />
            <em style={{ color: "#9ad8f5" }}>At your own pace.</em>
          </h2>
          <p className={styles.lede}>
            Meet Sanjay, your AI voice guide. Select a state to preview what you’ll see during a call.
          </p>

          <div className={styles.stateRow} role="group" aria-label="Preview call states">
            {STATES.map((item) => {
              const active = item.state === orbState;
              return (
                <button
                  key={item.state}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setOrbState(item.state)}
                  className={`${styles.stateBtn} ${active ? styles.stateBtnActive : ""}`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <p className={styles.caption} aria-live="polite">
            <VoiceWaveIcon size={15} accent="gold" />
            <span>{current.caption}</span>
          </p>

          <div className={styles.actions}>
            <Link href="/voice-development" prefetch={false} className={styles.primary}>
              <MicIcon size={15} />
              Open voice studio
              <ArrowRightIcon size={15} />
            </Link>
            <Link href="/voice-demo" prefetch={false} className={styles.secondary}>
              Try silent prototype
            </Link>
          </div>
        </div>

        <div className={styles.orbStage}>
          <VoiceOrbGlobe state={orbState} size={148} />
          <span className={styles.orbNote}>Silent preview</span>
        </div>
      </div>
    </section>
  );
}
