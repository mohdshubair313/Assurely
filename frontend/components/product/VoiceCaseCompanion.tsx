"use client";

import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  FileClauseIcon,
  RefreshIcon,
  ShieldCheckIcon,
} from "@/components/brand/AssurelyIcons";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { Input } from "@/components/createui/input";
import { UUID } from "@/lib/api-contracts";
import { useCaseTask } from "@/hooks/use-case-task";
import { bindVoiceCase, readCaseBinding, readReviewedCaptions } from "@/lib/voice/case-api";
import { caseBindingAttempt } from "@/lib/voice/binding-attempt";
import { CaptionDisplayController } from "@/lib/voice/caption-display";
import { attachCaptionLifecycle } from "@/lib/voice/caption-lifecycle";
import type { VoiceCaseBinding } from "@/lib/voice/case-contracts";
import EvidenceSources from "./EvidenceSources";

function ReviewedText({ binding }: { binding: VoiceCaseBinding }) {
  const display = useMemo(
    () => new CaptionDisplayController(binding, { read: readReviewedCaptions }),
    [binding]
  );
  const snapshot = useSyncExternalStore(
    display.subscribe,
    display.getSnapshot,
    display.getSnapshot
  );

  useEffect(
    () =>
      attachCaptionLifecycle(display, {
        documentEvents: document,
        windowEvents: window,
        visible: () => document.visibilityState === "visible",
        focused: () => document.hasFocus(),
        online: () => navigator.onLine,
      }),
    [display]
  );

  return (
    <div className="mt-4 flex flex-col gap-3">
      <p role="status" aria-live="polite" className="text-body-sm text-body">
        {snapshot.message}
      </p>
      {snapshot.packet && (
        <article
          aria-label="Freshly authorized reviewed report text"
          className="flex flex-col gap-3"
        >
          {snapshot.packet.sentences.map((sentence) => (
            <div key={sentence.id} className="rounded-xl border border-light bg-weakest p-4">
              <p className="text-body-sm text-strongest">{sentence.text}</p>
              <div className="mt-2 flex flex-col gap-2">
                {sentence.citations.map((citation) => (
                  <EvidenceSources key={citation.id} citation={citation} />
                ))}
              </div>
            </div>
          ))}
        </article>
      )}
    </div>
  );
}

export default function VoiceCaseCompanion({
  voice,
  account,
  enabled,
}: {
  voice: string;
  account: string;
  enabled: boolean;
}) {
  const inputId = useId();
  const [caseId, setCaseId] = useState("");
  const [binding, setBinding] = useState<VoiceCaseBinding | null>(null);
  const [show, setShow] = useState(false);
  const { run, busy, notice, pendingAction } = useCaseTask(`${account}:${voice}:${enabled}`);

  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      const candidate = window.location.hash.slice(1).trim().toLowerCase();
      if (UUID.test(candidate)) {
        setCaseId((prev) => prev || candidate);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <section
      className="flex flex-col gap-4 rounded-2xl border border-[#14356c]/15 bg-static p-5 shadow-neutral-xs sm:p-6 dark:border-[#a0bcde]/20 dark:bg-[#0e2240]/85"
      aria-label="Reviewed case companion"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-[#c39445]/30 bg-[#fff8e7] text-[#866121] dark:border-[#e7c47e]/30 dark:bg-[#2a2315] dark:text-[#e7c47e]">
            <FileClauseIcon size={18} accent="gold" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-heading-h5 font-semibold text-strongest">
              Reviewed case companion
            </h2>
            <p className="mt-1 text-body-sm text-body">
              Read the complete reviewed sentences and their source documents. This panel is not a live transcript. A separately enabled report-reading bridge can share this report with Vaani only with your report-speech permission and fresh server checks.
            </p>
          </div>
        </div>
        <Button asChild variant="neutral-light" appearance="ghost" size="lg" className="min-h-11 h-auto max-w-full py-2">
          <Link href={UUID.test(caseId) ? `/workspace#${caseId}` : "/workspace"}>
            <ButtonLabel className="whitespace-normal text-center">Continue in workspace</ButtonLabel>
            <ArrowRightIcon size={15} aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <p className="text-body-xs text-placeholder">
        One report version is fixed to this voice session. A changed report or human decision requires a new voice session.
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!enabled || busy || binding) return;
          setShow(false);
          void run(async ({ signal, commit }) => {
            const command = caseBindingAttempt(account, voice, caseId, sessionStorage);
            const selected = await bindVoiceCase(
              voice,
              command.case_id,
              command.idempotency_key,
              signal
            );
            commit(() => {
              setBinding(selected);
              setShow(true);
            });
          }, "bind");
        }}
      >
        <FieldGroup>
          <Field size="md">
            <FieldLabel htmlFor={inputId}>
              Existing case identifier — fictional staging cases only
            </FieldLabel>
            <Input
              id={inputId}
              maxLength={36}
              required
              value={caseId}
              disabled={!enabled || busy || Boolean(binding)}
              placeholder="36-character case UUID"
              onChange={(event) => {
                setShow(false);
                setCaseId(event.target.value);
              }}
            />
            <FieldDescription>
              Pre-filled automatically when opened from your workspace.
            </FieldDescription>
          </Field>

          <div className="flex flex-wrap gap-2.5">
            <Button
              type="submit"
              variant="primary"
              appearance="outline"
              size="lg"
              disabled={!enabled || busy || !UUID.test(caseId) || Boolean(binding)}
              loading={pendingAction === "bind"}
              className="min-h-11 h-auto max-w-full py-2"
            >
              <ShieldCheckIcon size={16} aria-hidden="true" />
              <ButtonLabel className="whitespace-normal text-center">Bind reviewed case</ButtonLabel>
            </Button>
            <Button
              type="button"
              variant="neutral-light"
              appearance="ghost"
              size="lg"
              disabled={!enabled || busy}
              loading={pendingAction === "recover"}
              onClick={() => {
                setShow(false);
                void run(async ({ signal, commit }) => {
                  const selected = await readCaseBinding(voice, signal);
                  commit(() => {
                    setCaseId(selected.case_id);
                    setBinding(selected);
                    setShow(true);
                  });
                }, "recover");
              }}
              className="min-h-11 h-auto max-w-full py-2"
            >
              <RefreshIcon size={16} aria-hidden="true" />
              <ButtonLabel className="whitespace-normal text-center">Recover and recheck bound case</ButtonLabel>
            </Button>
            <Button
              type="button"
              variant="neutral-light"
              appearance="ghost"
              size="lg"
              disabled={!show}
              onClick={() => setShow(false)}
              className="min-h-11 h-auto max-w-full py-2"
            >
              <ButtonLabel className="whitespace-normal text-center">Hide reviewed text</ButtonLabel>
            </Button>
          </div>
        </FieldGroup>
      </form>

      {!enabled && (
        <Badge
          variant="neutral"
          appearance="outline"
          size="sm"
          className="h-auto max-w-full whitespace-normal px-2.5 py-1.5 text-left leading-snug"
          leading={<FileClauseIcon size={13} aria-hidden="true" />}
        >
          Reviewed text is hidden until this session and current consent are authorized.
        </Badge>
      )}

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

      {enabled && show && binding && (
        <ReviewedText key={binding.binding_id} binding={binding} />
      )}
    </section>
  );
}
