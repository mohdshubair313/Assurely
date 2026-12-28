"use client";

import { useRef, useState } from "react";
import {
  ExternalLinkIcon,
  FileClauseIcon,
  RefreshIcon,
  ShieldCheckIcon,
} from "@/components/brand/AssurelyIcons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Checkbox } from "@/components/createui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { Input } from "@/components/createui/input";
import { Separator } from "@/components/createui/separator";
import { privateRequest } from "@/lib/private-policy-api";
import { identifier, object, text } from "@/lib/api-contracts";
import { useCaseTask } from "@/hooks/use-case-task";
import { usePrivateWorkspaceReady } from "@/hooks/use-private-workspace-ready";
import styles from "@/app/(product)/workspace/workspace.module.css";

const REVIEW_LABELS: Record<string, string> = {
  pending: "Review requested",
  assigned: "In review",
  approved: "Approved",
  revoked: "Approval withdrawn",
};

export default function PrivatePolicyReviewPanel() {
  const ready = usePrivateWorkspaceReady();
  const [queue, setQueue] = useState<{ id: string; state: string }[]>([]);
  const [review, setReview] = useState<Record<string, unknown> | null>(null);
  const [rules, setRules] = useState("");
  const [reason, setReason] = useState("");
  const [expiry, setExpiry] = useState("");
  const [matched, setMatched] = useState(false);
  const keys = useRef(new Map<string, string>());
  const { run, busy, notice, notify, pendingAction } = useCaseTask(
    `private-review:${String(review?.id ?? "queue")}`
  );

  return (
    <section className="flex flex-col gap-4" aria-labelledby="private-evidence-reviews-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="private-evidence-reviews-heading" className="font-display text-heading-h5 font-normal text-strongest">
            Private document evidence reviews
          </h2>
          <p className="text-body-sm text-placeholder">
            Requires independent qualified-policy-reviewer authorization and an assigned review. The existing graph-report advisor workflow remains separate.
          </p>
        </div>
        <Button
          variant="neutral-light"
          appearance="outline"
          size="md"
          className="min-h-11"
          loading={pendingAction === "load-queue"}
          disabled={busy || !ready}
          onClick={() =>
            void run(async ({ signal, commit }) => {
              const data = object(await privateRequest("customer-policy-reviews", undefined, signal));
              if (!Array.isArray(data.reviews)) {
                throw new Error("Review queue unavailable.");
              }
              const result = data.reviews.map((value) => {
                const item = object(value);
                return { id: identifier(item.id), state: text(item.state, 20) };
              });
              commit(() => setQueue(result));
            }, "load-queue")
          }
        >
          <RefreshIcon size={15} />
          <ButtonLabel>Load private evidence queue</ButtonLabel>
        </Button>
      </div>

      {queue.length > 0 && (
        <ul className="flex flex-col gap-2">
          {queue.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-light bg-weakest px-4 py-3"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <code className="break-all font-mono text-body-xs text-strongest">{item.id}</code>
                <Badge
                  variant={
                    item.state === "approved"
                      ? "success"
                      : item.state === "revoked"
                      ? "danger"
                      : "info"
                  }
                  appearance="soft"
                  size="sm"
                  shape="pill"
                >
                  {REVIEW_LABELS[item.state] ?? "Review pending"}
                </Badge>
              </div>
              <Button
                variant="neutral-light"
                appearance="outline"
                size="md"
                className="min-h-11"
                loading={pendingAction === `claim:${item.id}`}
                disabled={busy}
                onClick={() =>
                  void run(async ({ signal, commit }) => {
                    const result = object(
                      await privateRequest(`customer-policy-reviews/${item.id}/claim`, {}, signal)
                    );
                    commit(() => {
                      setReview(result);
                      setRules(JSON.stringify(result.product_kind === "life" ? result.proposed_life_rules : result.proposed_rules, null, 2));
                      setMatched(false);
                    });
                  }, `claim:${item.id}`)
                }
              >
                <ButtonLabel>Claim and inspect evidence</ButtonLabel>
              </Button>
            </li>
          ))}
        </ul>
      )}

      {review && (
        <div className="flex flex-col gap-4 rounded-2xl border border-[#c39445]/35 bg-weakest p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-heading-h5 font-normal text-strongest">
              {String(review.name)} · revision {String(review.revision)}
            </h3>
            {typeof review.state === "string" && (
              <Badge variant="info" appearance="soft" size="sm" shape="pill">
                {REVIEW_LABELS[review.state] ?? "Review pending"}
              </Badge>
            )}
          </div>

          <Accordion type="single" collapsible appearance="outline-rounded">
            <AccordionItem value="review-questions">
              <AccordionTrigger>
                <span>Member-specific questions and missing details</span>
              </AccordionTrigger>
              <AccordionContent>
                <pre className="whitespace-pre-wrap break-words font-mono text-body-xs text-body">
                  {JSON.stringify(
                    { members: review.members, questions: review.questions },
                    null,
                    2
                  )}
                </pre>
              </AccordionContent>
            </AccordionItem>
          </Accordion>

          {Array.isArray(review.documents) && review.documents.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-ui-caption-xs text-placeholder uppercase">
                Submitted policy PDFs
              </span>
              <div className="flex flex-wrap gap-2">
                {review.documents.map((value) => {
                  const document = object(value);
                  return (
                    <Button
                      key={identifier(document.id)}
                      asChild
                      variant="neutral-light"
                      appearance="outline"
                      size="md"
                      className="min-h-11"
                    >
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        href={`/api/backend/customer-policy-reviews/${identifier(review.id)}/documents/${identifier(document.id)}/file#page=1`}
                      >
                        <FileClauseIcon size={14} accent="sky" />
                        <ButtonLabel>
                          {text(document.filename, 120)} · {text(document.kind, 20)}
                        </ButtonLabel>
                        <ExternalLinkIcon size={13} />
                      </a>
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          <Separator />

          <FieldGroup>
            <Field size="md">
              <FieldLabel htmlFor="private-reviewed-rules">Source-checked rules JSON</FieldLabel>
              <textarea
                id="private-reviewed-rules"
                rows={7}
                className={`${styles.textarea} font-mono text-body-xs`}
                disabled={busy}
                value={rules}
                onChange={(event) => setRules(event.target.value)}
              />
            </Field>

            <Field orientation="horizontal" className="items-start whitespace-normal">
              <Checkbox
                id="private-review-match"
                variant="primary"
                size="sm"
                disabled={busy}
                checked={matched}
                onCheckedChange={(checked) => setMatched(checked === true)}
              />
              <FieldLabel htmlFor="private-review-match" className="font-normal leading-snug">
                I checked product identity, wording version, schedule, selected members, CIS and applicable endorsements
              </FieldLabel>
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field size="md">
                <FieldLabel htmlFor="private-review-reason">Private evidence review reason</FieldLabel>
                <Input
                  id="private-review-reason"
                  disabled={busy}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
              <Field size="md">
                <FieldLabel htmlFor="private-review-expiry">Approval expiry</FieldLabel>
                <Input
                  id="private-review-expiry"
                  disabled={busy}
                  type="datetime-local"
                  value={expiry}
                  onChange={(event) => setExpiry(event.target.value)}
                />
              </Field>
            </div>

            <div className={styles.actions}>
              {(["approve", "revoke"] as const).map((action) => (
                <Button
                  key={action}
                  variant={action === "approve" ? "primary" : "danger"}
                  appearance={action === "approve" ? "solid" : "outline"}
                  size="md"
                  className="min-h-11"
                  loading={pendingAction === `decide:${action}`}
                  disabled={busy || !reason.trim()}
                  onClick={() =>
                    void run(async ({ signal, commit }) => {
                      if (action === "approve" && !matched) {
                        throw new Error("Check document identity and applicability before approval.");
                      }
                      let parsedRules: Record<string, unknown> = {};
                      if (action === "approve") {
                        const parsedExpiry = Date.parse(expiry);
                        if (!expiry.trim() || !Number.isFinite(parsedExpiry) || parsedExpiry <= Date.now()) {
                          throw new Error("Choose a valid future approval expiry date and time.");
                        }
                        try {
                          parsedRules = JSON.parse(rules) as Record<string, unknown>;
                        } catch {
                          throw new Error("Source-checked rules JSON must be valid JSON.");
                        }
                      }
                      const body = {
                        revision: review.revision,
                        action,
                        reason,
                        ...(action === "approve"
                          ? {
                              ...(review.product_kind === "life" ? { life_rules: parsedRules } : { rules: { ...parsedRules, document_match_confirmed: matched } }),
                              expires_at: new Date(expiry).toISOString(),
                            }
                          : {}),
                      };
                      const fingerprint = `${review.id}:${JSON.stringify(body)}`;
                      if (!keys.current.has(fingerprint)) {
                        keys.current.set(fingerprint, crypto.randomUUID());
                      }
                      const result = await privateRequest(
                        `customer-policy-reviews/${identifier(review.id)}/decision`,
                        { ...body, request_key: keys.current.get(fingerprint) },
                        signal
                      );
                      commit(() => {
                        keys.current.delete(fingerprint);
                        setReview({ ...review, state: object(result).state });
                        notify(`Review decision recorded: ${String(object(result).state)}.`);
                      });
                    }, `decide:${action}`)
                  }
                >
                  <ShieldCheckIcon size={15} />
                  <ButtonLabel>
                    {action === "approve"
                      ? "Approve checked policy facts"
                      : "Revoke private evidence approval"}
                  </ButtonLabel>
                </Button>
              ))}
            </div>
          </FieldGroup>
        </div>
      )}

      {notice && (
        <InlineAlert
          variant={notice.failed ? "danger" : "success"}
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
    </section>
  );
}
