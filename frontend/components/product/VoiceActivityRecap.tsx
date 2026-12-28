"use client";

import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import {
  ChevronDownIcon,
  ClockIcon,
  RefreshIcon,
  ShieldCheckIcon,
} from "@/components/brand/AssurelyIcons";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { getConsents, updateConsent } from "@/lib/api-client";
import { useCaseTask } from "@/hooks/use-case-task";
import { readActivityRecap } from "@/lib/voice/activity";
import { ActivityRecapController } from "@/lib/voice/activity-display";
import { attachCaptionLifecycle } from "@/lib/voice/caption-lifecycle";
import EvidenceSources from "./EvidenceSources";

const statuses = {
  response_sent: "Backend response sent; audio playback unverified",
  delivery_uncertain: "Send outcome uncertain",
  interrupted: "Unsent response interrupted",
  failed: "Response failed",
  pending: "Response pending",
};

export default function VoiceActivityRecap({
  account,
  voice,
}: {
  account: string;
  voice: string;
}) {
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const [choice, setChoice] = useState<{ granted: boolean; description: string } | null>(null);
  const [show, setShow] = useState(false);
  const { run, busy, notice } = useCaseTask(`${account}:${voice}:activity`);
  const display = useMemo(
    () => new ActivityRecapController(voice, { read: readActivityRecap }),
    [voice]
  );
  const snapshot = useSyncExternalStore(
    display.subscribe,
    display.getSnapshot,
    display.getSnapshot
  );

  useEffect(() => {
    if (!show) {
      display.stop();
      return;
    }
    return attachCaptionLifecycle(display, {
      documentEvents: document,
      windowEvents: window,
      visible: () => document.visibilityState === "visible",
      focused: () => document.hasFocus(),
      online: () => navigator.onLine,
    });
  }, [display, show]);

  function hide() {
    display.stop();
    setShow(false);
  }

  return (
    <section
      className="flex flex-col rounded-2xl border border-[#14356c]/15 bg-static shadow-neutral-xs dark:border-[#a0bcde]/20 dark:bg-[#0e2240]/85"
      aria-label="Voice session activity recap"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl px-5 py-4 text-left transition-colors duration-150 hover:bg-[#14356c]/[0.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5ba9d8] sm:px-6 dark:hover:bg-[#78c4ef]/[0.06]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-[#14356c]/12 bg-[#eaf4fb] text-[#14356c] dark:border-[#78c4ef]/25 dark:bg-[#103460] dark:text-[#78c4ef]">
            <ClockIcon size={18} accent="sky" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-heading-h5 font-semibold text-strongest">
              Session activity recap
            </h2>
            <p className="text-body-xs text-placeholder">
              Optional summary consent · server response receipts &amp; permitted references
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {choice && (
            <Badge
              variant={choice.granted ? "success" : "warning"}
              appearance="soft"
              size="sm"
              shape="pill"
            >
              {choice.granted ? "Recap allowed" : "Recap not allowed"}
            </Badge>
          )}
          <ChevronDownIcon
            size={18}
            className={`text-placeholder transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </div>
      </button>

      {expanded && (
        <div
          id={panelId}
          className="flex flex-col gap-3 border-t border-light px-5 py-5 sm:px-6 dark:border-[#a0bcde]/15"
        >
          <p className="text-body-sm text-body">
            Review server response activity and currently permitted report sources. Audio playback is unverified. Raw questions and a conversation transcript are not retained here.
          </p>
          <p className="text-body-xs text-placeholder">
            Recap access uses separate summary consent. Withdrawal deletes optional saved report excerpts; minimal response and usage audit records remain. Earlier exports cannot be recalled.
          </p>

          <div className="flex flex-wrap gap-2.5">
            <Button
              variant="neutral-light"
              appearance="ghost"
              size="lg"
              disabled={busy}
              onClick={() => {
                hide();
                setChoice(null);
                void run(async ({ signal, commit }) => {
                  const rows = await getConsents({ signal });
                  const selected = rows.find((row) => row.scope === "voice_summary");
                  if (!selected) throw new Error("Summary permission is unavailable.");
                  commit(() =>
                    setChoice({ granted: selected.granted, description: selected.description })
                  );
                });
              }}
              className="min-h-11 h-auto max-w-full py-2"
            >
              <RefreshIcon size={16} aria-hidden="true" />
              <ButtonLabel className="whitespace-normal text-center">Load recap permission</ButtonLabel>
            </Button>

            <Button
              variant="primary"
              appearance="outline"
              size="lg"
              disabled={busy || !choice || choice.granted}
              onClick={() => {
                hide();
                void run(async ({ signal, commit }) => {
                  await updateConsent("voice_summary", "grant", { signal });
                  commit(() =>
                    setChoice((previous) => (previous ? { ...previous, granted: true } : null))
                  );
                });
              }}
              className="min-h-11 h-auto max-w-full py-2"
            >
              <ShieldCheckIcon size={16} aria-hidden="true" />
              <ButtonLabel className="whitespace-normal text-center">Allow recap access</ButtonLabel>
            </Button>

            <Button
              variant="danger"
              appearance="outline"
              size="lg"
              disabled={busy}
              onClick={() => {
                hide();
                setChoice(null);
                void run(async ({ signal, commit }) => {
                  await updateConsent("voice_summary", "revoke", { signal });
                  commit(() =>
                    setChoice({ granted: false, description: "Summary permission withdrawn." })
                  );
                });
              }}
              className="min-h-11 h-auto max-w-full py-2"
            >
              <ButtonLabel className="whitespace-normal text-center">Withdraw summary consent</ButtonLabel>
            </Button>

            <Button
              variant="primary"
              appearance="solid"
              size="lg"
              disabled={busy || !choice?.granted || show}
              onClick={() => setShow(true)}
              className="min-h-11 h-auto max-w-full py-2"
            >
              <ClockIcon size={16} aria-hidden="true" />
              <ButtonLabel className="whitespace-normal text-center">Check session activity</ButtonLabel>
            </Button>

            <Button
              variant="neutral-light"
              appearance="ghost"
              size="lg"
              disabled={!show}
              onClick={hide}
              className="min-h-11 h-auto max-w-full py-2"
            >
              <ButtonLabel className="whitespace-normal text-center">Hide recap</ButtonLabel>
            </Button>
          </div>

          {choice && <p className="text-body-xs text-placeholder">{choice.description}</p>}

          <p className="text-body-sm text-body" role="status">
            {snapshot.message}
          </p>

          {notice && (
            <InlineAlert
              variant={notice.failed ? "danger" : "info"}
              appearance="soft"
              role={notice.failed ? "alert" : "status"}
            >
              <InlineAlertContent>
                <InlineAlertDescription className="line-clamp-none">
                  {notice.text}
                </InlineAlertDescription>
              </InlineAlertContent>
            </InlineAlert>
          )}

          {snapshot.packet && (
            <div className="mt-2 flex flex-col gap-4">
              {!snapshot.packet.events.length && (
                <p className="text-body-sm text-placeholder">
                  No response activity was recorded for this session.
                </p>
              )}
              <ol className="flex flex-col gap-2">
                {snapshot.packet.events.map((event) => (
                  <li
                    key={event.response_id}
                    className="rounded-xl border border-light bg-weakest px-3.5 py-2.5 text-body-sm text-strongest"
                  >
                    <span>
                      {event.intent === "report_read"
                        ? "Reviewed report request"
                        : "Request outside supported voice commands"}
                      : {statuses[event.status]}.
                    </span>
                  </li>
                ))}
              </ol>
              {snapshot.packet.report_availability === "unavailable" && (
                <p className="text-body-sm text-placeholder">
                  Report text is currently unavailable. Check the case workspace for its review status.
                </p>
              )}
              {snapshot.packet.reviewed_report && (
                <article
                  aria-label="Currently authorized report references"
                  className="flex flex-col gap-3"
                >
                  <h3 className="text-heading-h6 font-semibold text-strongest">
                    Currently authorized report references
                  </h3>
                  {snapshot.packet.reviewed_report.sentences.map((sentence) => (
                    <div key={sentence.id} className="rounded-xl border border-light bg-weakest p-4">
                      <p className="text-body-sm text-strongest">{sentence.text}</p>
                      <div className="mt-2 flex flex-col gap-2">
                        {sentence.citations.map((citation, index) => (
                          <EvidenceSources key={`${citation.id}:${index}`} citation={citation} />
                        ))}
                      </div>
                    </div>
                  ))}
                </article>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
