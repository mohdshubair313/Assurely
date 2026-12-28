"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { RiFileCopyLine } from "@create-ui/assets/icons";
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  MicIcon,
  ShieldCheckIcon,
  VoiceWaveIcon,
} from "@/components/brand/AssurelyIcons";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { InlineAlert, InlineAlertContent, InlineAlertDescription, InlineAlertIcon } from "@/components/createui/inline-alert";
import { Separator } from "@/components/createui/separator";
import { StatusBadge } from "@/components/createui/status-badge";
import { buildVoiceCaseLink, formatCaseReference } from "@/lib/workspace-case";
import styles from "@/app/(product)/workspace/workspace.module.css";

export default function VoiceGuideEntryCard({ sessionId }: { sessionId: string }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();
  const voiceHref = buildVoiceCaseLink(sessionId);

  useEffect(() => {
    if (!drawerOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (cardRef.current && !cardRef.current.contains(document.activeElement)) return;
      event.preventDefault();
      setDrawerOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  async function copyCaseId() {
    if (!sessionId) return;
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(sessionId);
      setCopyFallback(false);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyFallback(true);
    }
  }

  return (
    <section
      ref={cardRef}
      aria-labelledby="sanjay-voice-heading"
      className={styles.beamFrame}
    >
      <div className={styles.beamInner}>
        <div className={styles.voiceHero} data-voice-stage>
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col items-start gap-4 sm:flex-row sm:gap-5">
              <div className={styles.miniOrbStage} aria-hidden="true">
                <span className={styles.miniOrbRing} />
                <span className={styles.miniOrbRingTwo} />
                <span className={styles.miniOrbCore} />
              </div>

              <div className="flex min-w-0 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#fff0cf]/30 bg-[#fff0cf]/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#fff0cf]">
                    <ShieldCheckIcon size={13} accent="gold" aria-hidden="true" />
                    Disclosed AI Voice Guide
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-body-xs text-[#d9e3ef]">
                    <StatusBadge variant="info" size="sm" />
                    <span>Explicit consent required</span>
                  </span>
                </div>
                <h2
                  id="sanjay-voice-heading"
                  className="font-display text-heading-h3 font-normal text-[#fff3db]"
                >
                  Talk to Sanjay
                </h2>
                <p className="max-w-2xl text-body-sm leading-relaxed text-[#d9e3ef]">
                  Try a fictional conversation with Sanjay, Assurely&apos;s AI voice guide. Audio requires microphone and Vaani processing consent. Link a reviewed case only if you want Sanjay to read its report.
                </p>
              </div>
            </div>

            <button
              ref={triggerRef}
              type="button"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((prev) => !prev)}
              className={`${styles.heroGhostBtn} min-h-[44px] shrink-0`}
            >
              <span>{drawerOpen ? "Hide prep checklist" : "Pre-flight & case link"}</span>
              <ChevronDownIcon
                size={16}
                className={drawerOpen ? "rotate-180 transition-transform duration-200" : "transition-transform duration-200"}
              />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-7">
          <AnimatePresence initial={false}>
            {drawerOpen && (
              <motion.div
                key="voice-prep-drawer"
                initial={reduceMotion ? false : { opacity: 0, transform: "translateY(6px)" }}
                animate={{ opacity: 1, transform: "translateY(0px)" }}
                exit={reduceMotion ? undefined : { opacity: 0, transform: "translateY(4px)" }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                className="mb-5 rounded-2xl border border-[var(--ws-line)] bg-[var(--ws-surface-alt)]/70 p-4 sm:p-5"
              >
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="flex flex-col gap-2.5">
                    <h3 className="text-body-sm font-semibold text-strongest">
                      Before audio connects
                    </h3>
                    <ul className="flex flex-col gap-2.5 text-body-xs text-body">
                      <li className="flex items-start gap-2.5">
                        <MicIcon size={15} accent="sky" className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>Browser microphone check runs locally before any provider call.</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <ShieldCheckIcon size={15} accent="gold" className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>Report reading uses a separate optional permission and checks independent approval live.</span>
                      </li>
                    </ul>
                  </div>

                  <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface)] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ui-caption-xs text-placeholder uppercase">
                        Workspace case reference
                      </span>
                      <Badge variant="neutral" appearance="outline" size="xs">
                        {formatCaseReference(sessionId)}
                      </Badge>
                    </div>
                    <p className="text-body-xs text-body">
                      Opening Sanjay&apos;s voice guide keeps this case reference handy so you can bind an approved report in the companion.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="neutral-light"
                        appearance="soft"
                        size="lg"
                        onClick={() => void copyCaseId()}
                        disabled={!sessionId}
                        className="min-h-11 h-auto max-w-full py-2"
                      >
                        {copied ? <CheckIcon size={14} accent="gold" /> : <RiFileCopyLine />}
                        <ButtonLabel className="whitespace-normal text-center">{copied ? "Case ID copied" : "Copy case ID"}</ButtonLabel>
                      </Button>
                    </div>
                    {copyFallback && <label className="text-body-xs">Copy this case ID manually
                      <input className="mt-1 w-full rounded border p-2" readOnly value={sessionId} onFocus={event => event.target.select()} />
                    </label>}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <Button asChild variant="primary" appearance="solid" size="lg" className="min-h-11 h-auto max-w-full w-full py-2 sm:w-auto">
                <Link href={voiceHref}>
                  <VoiceWaveIcon size={18} />
                  <ButtonLabel className="whitespace-normal text-center">Open Sanjay voice guide</ButtonLabel>
                  <ArrowRightIcon size={16} />
                </Link>
              </Button>
              <Button asChild variant="neutral-light" appearance="outline" size="lg" className="min-h-11 h-auto max-w-full w-full py-2 sm:w-auto">
                <Link href="/voice-demo">
                  <ButtonLabel className="whitespace-normal text-center">Try fictional text simulation</ButtonLabel>
                </Link>
              </Button>
            </div>

            <InlineAlert variant="neutral" appearance="soft" layout="horizontal" className="sm:max-w-sm">
              <InlineAlertIcon>
                <ShieldCheckIcon size={17} accent="sky" />
              </InlineAlertIcon>
              <InlineAlertContent>
                <InlineAlertDescription className="line-clamp-none">
                  Sanjay can show you where to upload a policy or look for a clause. Ask about your actual cover in the workspace.
                </InlineAlertDescription>
              </InlineAlertContent>
            </InlineAlert>
          </div>

          <Separator className="my-5" />

          <div className="flex flex-wrap items-center gap-3 text-body-xs text-placeholder">
            <span className={styles.sourceChip}>Interactive 3D voice orb</span>
            <span className={styles.verifiedChip}>Local mic pre-check · zero sample storage</span>
          </div>
        </div>
      </div>
    </section>
  );
}
