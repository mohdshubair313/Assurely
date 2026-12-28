"use client";

import { useEffect, useRef, useState } from "react";
import {
  ClockIcon,
  ExternalLinkIcon,
  FileClauseIcon,
  RefreshIcon,
} from "@/components/brand/AssurelyIcons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { InlineAlert, InlineAlertContent, InlineAlertDescription, InlineAlertIcon } from "@/components/createui/inline-alert";
import type { PrivateAnswer } from "@/lib/private-policy-api";
import styles from "@/app/(product)/workspace/workspace.module.css";

const STATUS_LABELS: Record<PrivateAnswer["status"], string> = {
  answered: "Verified answer",
  needs_input: "More details needed",
  review_required: "Review required",
  unavailable: "Unavailable",
};

function isOwnPolicyFileUrl(url: string): boolean {
  return /^\/api\/backend\/customer-policies\/[a-f0-9-]{36}\/documents\/[a-f0-9-]{36}\/file(?:#page=\d+)?$/i.test(url);
}

function stampOwnPdfOpen(ref: { current: number }, url: string) {
  if (isOwnPolicyFileUrl(url)) {
    ref.current = Date.now();
  }
}

export default function PrivatePolicyEvidence({
  answer,
  onRefresh,
  refreshing = false,
}: {
  answer: PrivateAnswer;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const sourced = answer.claims.length > 0 || answer.supporting_clauses.length > 0;
  const [current, setCurrent] = useState(() => Date.parse(answer.display_until) > Date.now());
  const openedOwnPdfAt = useRef(0);

  useEffect(() => {
    const expire = () => setCurrent(false);
    const expireIfExpired = () => {
      if (Date.parse(answer.display_until) <= Date.now()) expire();
    };
    const recentlyOpenedPdf = () =>
      openedOwnPdfAt.current > 0 && Date.now() - openedOwnPdfAt.current < 30_000;
    const handleBlur = () => {
      if (recentlyOpenedPdf()) {
        expireIfExpired();
        return;
      }
      expire();
    };
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") {
        if (recentlyOpenedPdf()) {
          expireIfExpired();
          return;
        }
        expire();
      } else {
        expireIfExpired();
      }
    };
    const handleFocus = () => {
      openedOwnPdfAt.current = 0;
      expireIfExpired();
    };
    const timer = setTimeout(expire, Math.max(0, Date.parse(answer.display_until) - Date.now()));
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("offline", expire);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("offline", expire);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [answer.display_until]);

  if (sourced && !current) {
    return (
      <InlineAlert variant="warning" appearance="soft" layout="vertical" role="status">
        <InlineAlertIcon>
          <ClockIcon size={17} />
        </InlineAlertIcon>
        <InlineAlertContent>
          <InlineAlertDescription className="line-clamp-none">
            Refresh this answer to recheck permission, document revision and review approval before reading its explanation or evidence.
          </InlineAlertDescription>
          {onRefresh && (
            <div className="mt-2">
              <Button
                type="button"
                variant="neutral-light"
                appearance="outline"
                size="md"
                className="min-h-11"
                loading={refreshing}
                disabled={refreshing}
                onClick={onRefresh}
              >
                <RefreshIcon size={14} />
                <ButtonLabel>Recheck &amp; refresh answer</ButtonLabel>
              </Button>
            </div>
          )}
        </InlineAlertContent>
      </InlineAlert>
    );
  }

  const badgeVariant =
    answer.status === "answered"
      ? "success"
      : answer.status === "needs_input"
      ? "info"
      : "warning";

  const statusNote =
    answer.status === "answered"
      ? "Released after verification · citations and dates attached below"
      : answer.status === "review_required"
      ? "Held for independent review · no policy-specific conclusion released"
      : answer.status === "needs_input"
      ? "More details needed before this calculation can finish"
      : "Check currently unavailable from the supplied documents";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={badgeVariant} appearance="soft" size="md" shape="pill">
          {STATUS_LABELS[answer.status]}
        </Badge>
        <span className="text-body-xs text-placeholder">{statusNote}</span>
      </div>

      <p className="whitespace-pre-wrap text-body-sm leading-relaxed text-strongest">
        {answer.explanation}
      </p>

      {answer.supporting_clauses.length > 0 && (
        <section
          aria-label="Evidence awaiting review"
          className="flex flex-col gap-2.5 rounded-2xl border border-[#c39445]/35 bg-[var(--ws-gold-soft)]/55 p-4"
        >
          <p className="text-body-xs font-semibold text-strongest">
            Supporting excerpts only — applicability is awaiting review.
          </p>
          <Accordion type="multiple" appearance="outline-rounded">
            {answer.supporting_clauses.map((source, index) => (
              <AccordionItem key={index} value={`support-${index}`}>
                <AccordionTrigger icon={<FileClauseIcon size={15} accent="gold" />}>
                  <span className="flex flex-wrap items-center gap-2">
                    <span>Review evidence · page {source.pdf_page}</span>
                    <span className={styles.verifiedChip}>
                      Last verified {source.last_verified}
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <blockquote className="border-l-2 border-[#c39445] pl-3.5 text-body-xs italic leading-relaxed text-body">
                    {source.quote}
                  </blockquote>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => stampOwnPdfOpen(openedOwnPdfAt, source.url)}
                    className="inline-flex min-h-11 w-fit items-center gap-1.5 py-2 text-body-xs font-semibold text-primary-base hover:text-primary-strong hover:underline"
                  >
                    <span>
                      Open {source.clause} on page {source.pdf_page}
                    </span>
                    <ExternalLinkIcon size={13} aria-hidden="true" />
                  </a>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      )}

      {answer.claims.map((claim, index) => (
        <Accordion key={index} type="multiple" appearance="outline-rounded">
          {claim.sources.map((source, sourceIndex) => (
            <AccordionItem key={sourceIndex} value={`claim-${index}-${sourceIndex}`}>
              <AccordionTrigger icon={<FileClauseIcon size={15} accent="sky" />}>
                <span className="flex flex-wrap items-center gap-2">
                  <span>Policy page {source.pdf_page}</span>
                  <span className={styles.verifiedChip}>
                    Last verified {source.last_verified}
                  </span>
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <blockquote className="border-l-2 border-[#5ba9d8] pl-3.5 text-body-xs italic leading-relaxed text-body">
                  {source.quote}
                </blockquote>
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => stampOwnPdfOpen(openedOwnPdfAt, source.url)}
                  className="inline-flex min-h-11 w-fit items-center gap-1.5 py-2 text-body-xs font-semibold text-primary-base hover:text-primary-strong hover:underline"
                >
                  <span>
                    Open {source.clause} on page {source.pdf_page}
                  </span>
                  <ExternalLinkIcon size={13} aria-hidden="true" />
                </a>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      ))}

      {answer.calculations.length > 0 && (
        <Accordion type="multiple" appearance="filled-rounded">
          {answer.calculations.map((calculation, index) => (
            <AccordionItem key={index} value={`calc-${index}`}>
              <AccordionTrigger>
                <span className="font-mono font-semibold">
                  {calculation.label}: {String(calculation.result)}
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <p className="font-mono text-body-xs text-body">{calculation.expression}</p>
                <dl className="grid gap-2 sm:grid-cols-2">
                  {Object.entries(calculation.inputs).map(([name, value]) => (
                    <div key={name} className="rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface)] px-3.5 py-2.5">
                      <dt className="text-ui-caption-xs text-placeholder capitalize">
                        {name.replaceAll("_", " ")}
                      </dt>
                      <dd className="font-mono text-body-xs font-semibold text-strongest">
                        {String(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </div>
  );
}
