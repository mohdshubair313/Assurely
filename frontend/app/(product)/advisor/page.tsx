"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { RiSearchLine, RiShieldCheckLine } from "@create-ui/assets/icons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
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
      <header className={styles.header}>
        <div>
          <Badge variant="primary" appearance="soft" size="sm" shape="pill">
            INDEPENDENT REVIEW
          </Badge>
          <h1>Advisor workspace.</h1>
          <p>
            Review the exact report and scenario before recording a decision. Access requires an authorized advisor account.
          </p>
        </div>
        <Button asChild variant="neutral-light" appearance="outline" size="md">
          <Link href="/sign-in">
            <ButtonLabel>Sign in</ButtonLabel>
          </Link>
        </Button>
      </header>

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
                <RiSearchLine />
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

        <div className={styles.panel}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2>Record your decision</h2>
            {review && (
              <Badge variant="info" appearance="soft" size="sm" shape="pill">
                {review.review_status} · Rev {review.revision}
              </Badge>
            )}
          </div>
          <p className="text-body-sm text-placeholder">
            {review
              ? `Review status: ${review.review_status} · Revision ${review.revision}`
              : "Load a report before making a decision."}
          </p>

          <FieldGroup className="mt-4">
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
                disabled={busy || !review || !reason.trim() || !expiry}
                onClick={() => void run(({ signal, commit }) => decide("approve", signal, commit))}
              >
                <RiShieldCheckLine />
                <ButtonLabel>Approve reviewed report</ButtonLabel>
              </Button>
              <Button
                variant="danger"
                appearance="outline"
                size="md"
                disabled={busy || !review || !reason.trim()}
                onClick={() => void run(({ signal, commit }) => decide("revoke", signal, commit))}
              >
                <ButtonLabel>Revoke approval</ButtonLabel>
              </Button>
            </div>
          </FieldGroup>
        </div>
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
              <div key={index} className={styles.claim}>
                <p className="text-body-sm text-strongest">{sentence.text}</p>
                <div className="mt-2 flex flex-col gap-2">
                  {sentence.citations.map((c, i) => (
                    <EvidenceSources key={i} citation={c} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <Accordion type="single" collapsible appearance="outline-rounded">
              <AccordionItem value="bound-scenario">
                <AccordionTrigger>
                  <span>Bound policy scenario</span>
                </AccordionTrigger>
                <AccordionContent>
                  <pre className={styles.reply}>{JSON.stringify(review.scenario, null, 2)}</pre>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>
        </article>
      )}
    </section>
  );
}
