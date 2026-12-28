"use client";

import { useRef, useState } from "react";
import AssurelyMark from "@/components/brand/AssurelyMark";
import { SearchLensIcon, ShieldCheckIcon } from "@/components/brand/AssurelyIcons";
import { AnswerBlock, ApprovalGateCard } from "@/components/ui/AffectUI";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { Input } from "@/components/createui/input";
import { readReview, snapshotReview, decideReview, type Review } from "@/lib/api-client";
import { UUID, DIGEST, decisionRequest } from "@/lib/api-contracts";
import { useCaseTask } from "@/hooks/use-case-task";
import styles from "../workspace/workspace.module.css";
import EvidenceSources from "@/components/product/EvidenceSources";
import PrivatePolicyReviewPanel from "@/components/product/PrivatePolicyReviewPanel";

export default function Advisor() {
  const [session, setSession] = useState("");
  const [digest, setDigest] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [reason, setReason] = useState("");
  const [expiry, setExpiry] = useState("");
  const { run, busy, notice, notify } = useCaseTask(`${session}/${digest}`);
  const error = notice?.text ?? "";
  const requests = useRef(new Map<string, string>());

  async function decide(
    action: "approve" | "revoke",
    signal: AbortSignal,
    commit: (update: () => void) => void
  ) {
    if (!review) return;
    if (action === "approve" && !Number.isFinite(Date.parse(expiry))) {
      throw new Error("Choose a valid future approval expiry.");
    }
    const expires = action === "approve" ? new Date(expiry).toISOString() : null;
    const binding = JSON.stringify([review.report_digest, review.revision, action, reason, expires]);
    if (!requests.current.has(binding)) requests.current.set(binding, crypto.randomUUID());
    const reference = review.report_digest;
    const command = decisionRequest({
      action,
      reason,
      expires_at: expires,
      expected_revision: review.revision,
      request_key: requests.current.get(binding),
    });
    setReview(null);
    await decideReview(reference, command, { signal });
    const result = await readReview(reference, { signal });
    commit(() => {
      setReview(result);
      notify("Decision recorded. Customer release still requires fresh verification.");
    });
  }

  return (
    <section className={styles.page}>
      <div className={styles.heroBand}>
        <div className={styles.heroBackdrop} aria-hidden="true" />
        <header className={styles.header}>
          <div className={styles.heroIntro}>
            <div className={styles.eyebrow}>
              <AssurelyMark size={18} variant="light" animated />
              <span className={styles.eyebrowRule} aria-hidden="true" />
              <span>Independent Review</span>
            </div>
            <h1>Advisor workspace</h1>
            <p>
              Review the exact report and scenario before recording a decision. Access requires an authorized advisor account.
            </p>
          </div>
        </header>
      </div>

      <div className={styles.panel}>
        <PrivatePolicyReviewPanel />
      </div>

      <div className={styles.grid}>
        <div className={styles.panel}>
          <h2>Find the report</h2>
          <FieldGroup className="mt-3">
            <Field size="md">
              <FieldLabel htmlFor="advisor-case">Case identifier</FieldLabel>
              <Input
                id="advisor-case"
                disabled={busy}
                placeholder="36-character case UUID"
                value={session}
                onChange={(e) => {
                  setSession(e.target.value);
                  setReview(null);
                }}
              />
            </Field>
            <div>
              <Button
                variant="primary"
                appearance="outline"
                size="md"
                className="min-h-11"
                disabled={busy || !UUID.test(session)}
                onClick={() =>
                  void run(async ({ signal, commit }) => {
                    setReview(null);
                    const snapshot = await snapshotReview(session, { signal });
                    const result = await readReview(snapshot.report_digest, { signal });
                    commit(() => {
                      setDigest(result.report_digest);
                      setReview(result);
                    });
                  })
                }
              >
                <SearchLensIcon size={16} />
                <ButtonLabel>Load current case report</ButtonLabel>
              </Button>
            </div>

            <Field size="md">
              <FieldLabel htmlFor="advisor-digest">Or exact report reference</FieldLabel>
              <Input
                id="advisor-digest"
                disabled={busy}
                placeholder="64-character SHA-256 report digest"
                value={digest}
                onChange={(e) => {
                  setDigest(e.target.value);
                  setReview(null);
                }}
              />
            </Field>
            <div>
              <Button
                variant="neutral-light"
                appearance="outline"
                size="md"
                className="min-h-11"
                disabled={busy || !DIGEST.test(digest)}
                onClick={() =>
                  void run(async ({ signal, commit }) => {
                    setReview(null);
                    const result = await readReview(digest, { signal });
                    commit(() => setReview(result));
                  })
                }
              >
                <ButtonLabel>Read report</ButtonLabel>
              </Button>
            </div>
          </FieldGroup>
        </div>

        <ApprovalGateCard
          tone={review ? "verified" : "advisory"}
          badge={review ? `${review.review_status} · Rev ${review.revision}` : "Human-in-the-loop gate"}
          title="Record your decision"
          description={
            review
              ? `Review status: ${review.review_status} · Revision ${review.revision}`
              : "Load an authorized report on the left to reveal decision controls."
          }
        >
          {review && (
          <FieldGroup>
            <Field size="md">
              <FieldLabel htmlFor="review-reason">Review reason</FieldLabel>
              <Input
                id="review-reason"
                maxLength={2000}
                disabled={busy}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <Field size="md">
              <FieldLabel htmlFor="review-expiry">Approval expires at</FieldLabel>
              <Input
                id="review-expiry"
                type="datetime-local"
                disabled={busy}
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
              />
              <FieldDescription>
                Approval applies only to this report. Choose a future expiry within seven days; policy-source expiry may shorten this window further.
              </FieldDescription>
            </Field>

            <div className={styles.actions}>
              <Button
                variant="primary"
                appearance="solid"
                size="md"
                className="min-h-11"
                disabled={busy || !review || !reason.trim() || !expiry}
                onClick={() => void run(({ signal, commit }) => decide("approve", signal, commit))}
              >
                <ShieldCheckIcon size={16} accent="gold" />
                <ButtonLabel>Approve reviewed report</ButtonLabel>
              </Button>
              <Button
                variant="danger"
                appearance="outline"
                size="md"
                className="min-h-11"
                disabled={busy || !review || !reason.trim()}
                onClick={() => void run(({ signal, commit }) => decide("revoke", signal, commit))}
              >
                <ButtonLabel>Revoke approval</ButtonLabel>
              </Button>
            </div>
          </FieldGroup>
          )}
        </ApprovalGateCard>
      </div>

      {error && (
        <div className="mb-5">
          <InlineAlert
            variant={notice?.failed ? "danger" : "info"}
            appearance="soft"
            layout="horizontal"
            role={notice?.failed ? "alert" : "status"}
          >
            <InlineAlertContent>
              <InlineAlertDescription className="line-clamp-none">{error}</InlineAlertDescription>
            </InlineAlertContent>
          </InlineAlert>
        </div>
      )}

      {review && (
        <article className={styles.panel}>
          <h2>Exact report under review</h2>
          <div className="mt-4 flex flex-col gap-3">
            {review.report.sentences?.map((sentence, index) => (
              <AnswerBlock
                key={index}
                status="verified"
                label={`Statement ${String(index + 1).padStart(2, "0")}`}
                citations={
                  <div className="flex w-full flex-col gap-2">
                    {sentence.citations.map((c, i) => (
                      <EvidenceSources key={i} citation={c} />
                    ))}
                  </div>
                }
              >
                <p className="text-body-sm">{sentence.text}</p>
              </AnswerBlock>
            ))}
          </div>
          <div className="mt-4">
            <Accordion type="single" collapsible appearance="outline-rounded">
              <AccordionItem value="bound-scenario">
                <AccordionTrigger>
                  <span>Bound policy scenario</span>
                </AccordionTrigger>
                <AccordionContent>
                  <pre className={`${styles.reply} break-words`}>{JSON.stringify(review.scenario, null, 2)}</pre>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>
        </article>
      )}
    </section>
  );
}
