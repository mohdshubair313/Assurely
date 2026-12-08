"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiCheckLine,
  RiFileCopyLine,
  RiMicLine,
  RiShieldCheckLine,
  RiVoiceprintLine,
} from "@create-ui/assets/icons";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { FeaturedIcon } from "@/components/createui/featured-icon";
import { InlineAlert, InlineAlertContent, InlineAlertDescription, InlineAlertIcon } from "@/components/createui/inline-alert";
import { Separator } from "@/components/createui/separator";
import { StatusBadge } from "@/components/createui/status-badge";
import { buildVoiceCaseLink, formatCaseReference } from "@/lib/workspace-case";

export default function VoiceGuideEntryCard({ sessionId }: { sessionId: string }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const reduceMotion = useReducedMotion();
  const voiceHref = buildVoiceCaseLink(sessionId);

  async function copyCaseId() {
    if (!sessionId || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(sessionId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Clipboard permission unavailable; user can copy from the case bar. */
    }
  }

  return (
    <section
      aria-labelledby="sanjay-voice-heading"
      className="rounded-2xl border border-light bg-static p-6 shadow-neutral-xs sm:p-7"
    >
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <FeaturedIcon variant="primary" appearance="soft" size="lg" shape="rounded">
            <RiVoiceprintLine />
          </FeaturedIcon>
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info" appearance="soft" size="sm" shape="pill" leading={<RiShieldCheckLine />}>
                Disclosed AI Voice Guide
              </Badge>
              <span className="inline-flex items-center gap-1.5 text-body-xs text-placeholder">
                <StatusBadge variant="info" size="sm" />
                <span>Explicit consent required</span>
              </span>
            </div>
            <h2
              id="sanjay-voice-heading"
              className="font-display text-heading-h4 text-strongest"
            >
              Talk to Sanjay
            </h2>
            <p className="max-w-2xl text-body-sm text-body leading-relaxed">
              Sanjay is Assurely&apos;s AI insurance guide for spoken policy explanations. Voice audio connects only after you review the AI disclosure, grant microphone and Vaani processing consent, and bind an authorized case.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="neutral-light"
          appearance="outline"
          size="md"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen((prev) => !prev)}
          className="shrink-0"
        >
          <ButtonLabel>{drawerOpen ? "Hide prep checklist" : "Pre-flight & case link"}</ButtonLabel>
          <RiArrowDownSLine
            className={drawerOpen ? "rotate-180 transition-transform duration-200" : "transition-transform duration-200"}
          />
        </Button>
      </div>

      <AnimatePresence initial={false}>
        {drawerOpen && (
          <motion.div
            key="voice-prep-drawer"
            initial={reduceMotion ? false : { opacity: 0, transform: "translateY(6px)" }}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            exit={reduceMotion ? undefined : { opacity: 0, transform: "translateY(4px)" }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            className="mt-5 rounded-xl border border-light bg-weakest p-5"
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-2.5">
                <h3 className="text-body-sm font-semibold text-strongest">
                  Before audio connects
                </h3>
                <ul className="flex flex-col gap-2 text-body-xs text-body">
                  <li className="flex items-start gap-2">
                    <RiMicLine className="mt-0.5 size-4 shrink-0 text-primary-base" aria-hidden="true" />
                    <span>Browser microphone check runs locally before any provider call.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <RiShieldCheckLine className="mt-0.5 size-4 shrink-0 text-primary-base" aria-hidden="true" />
                    <span>Report reading uses a separate optional permission and checks independent approval live.</span>
                  </li>
                </ul>
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border border-light bg-static p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ui-caption-xs text-placeholder uppercase">
                    Active case ready to bind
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
                    size="sm"
                    onClick={() => void copyCaseId()}
                    disabled={!sessionId}
                  >
                    {copied ? <RiCheckLine /> : <RiFileCopyLine />}
                    <ButtonLabel>{copied ? "Case ID copied" : "Copy case ID"}</ButtonLabel>
                  </Button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Separator className="my-5" />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="primary" appearance="solid" size="lg">
            <Link href={voiceHref}>
              <RiVoiceprintLine />
              <ButtonLabel>Open Sanjay voice guide</ButtonLabel>
              <RiArrowRightLine />
            </Link>
          </Button>
          <Button asChild variant="neutral-light" appearance="outline" size="lg">
            <Link href="/voice-demo">
              <ButtonLabel>Try text-only language preview</ButtonLabel>
            </Link>
          </Button>
        </div>

        <InlineAlert variant="neutral" appearance="soft" layout="horizontal" className="sm:max-w-sm">
          <InlineAlertIcon>
            <RiShieldCheckLine />
          </InlineAlertIcon>
          <InlineAlertContent>
            <InlineAlertDescription className="line-clamp-none">
              Sanjay explains policy terms and cannot approve claims or replace a qualified human reviewer.
            </InlineAlertDescription>
          </InlineAlertContent>
        </InlineAlert>
      </div>
    </section>
  );
}
