"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshIcon, ShieldCheckIcon } from "@/components/brand/AssurelyIcons";
import { Button, ButtonLabel } from "@/components/createui/button";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { StatusBadge } from "@/components/createui/status-badge";
import { getHumanReview, requestHumanReview, type HumanReviewRequest } from "@/lib/api-client";
import { reviewAttempt, confirmReviewAttempt } from "@/lib/human-review-attempt";
import type { CaseTask } from "@/hooks/use-case-task";
import styles from "@/app/(product)/workspace/workspace.module.css";

const labels: Record<HumanReviewRequest["status"], string> = {
  pending: "Saved; waiting for assignment",
  assigned: "Assigned for human review",
  in_review: "Human review in progress",
  decision_recorded: "A human decision was recorded; fresh release checks still apply",
};

function formatTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(parsed)) + " IST";
  } catch {
    return iso;
  }
}

export default function HumanReviewPanel({
  session,
  account,
  busy,
  pendingAction,
  run,
  beforeRequest,
  onStatusChange,
  onStateChange,
}: {
  session: string;
  account: string;
  busy: boolean;
  pendingAction?: string;
  run: (action: (task: CaseTask) => Promise<void>, actionName?: string) => Promise<void>;
  beforeRequest: () => void;
  onStatusChange?: (request: HumanReviewRequest | null) => void;
  onStateChange?: (state: "loading" | "ready" | "error") => void;
}) {
  const [view, setView] = useState<{ request: HumanReviewRequest | null } | null>(null);
  const [receiptState, setReceiptState] = useState<"loading" | "ready" | "error">("loading");
  const onStatusRef = useRef(onStatusChange);
  const onStateRef = useRef(onStateChange);
  useEffect(() => { onStatusRef.current = onStatusChange; }, [onStatusChange]);
  useEffect(() => { onStateRef.current = onStateChange; }, [onStateChange]);
  useEffect(() => {
    const controller = new AbortController();
    onStateRef.current?.("loading");
    getHumanReview(session, { signal: controller.signal }).then((request) => {
      if (controller.signal.aborted) return;
      setView({ request });
      setReceiptState("ready");
      onStateRef.current?.("ready");
      onStatusRef.current?.(request);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setReceiptState("error");
        onStateRef.current?.("error");
      }
    });
    return () => controller.abort();
  }, [account, session]);

  return (
    <section className={styles.panel} aria-label="Human review request">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2>Ask for human review</h2>
        <span className={styles.verifiedChip}>
          <ShieldCheckIcon size={13} aria-hidden="true" />
          Independent approval gate
        </span>
      </div>
      <p className="text-body-sm text-body">
        This saves a request for your case. It does not connect a human or confirm a notification. Voice minutes, payment and microphone access are not required.
      </p>
      <p className="mt-2 text-body-xs text-placeholder">
        A new request requires a fresh human decision before a prepared report can be released. The AI cannot provide that approval.
      </p>

      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          variant="primary"
          appearance="outline"
          size="md"
          className="min-h-11"
          loading={pendingAction === "request-review"}
          disabled={busy || receiptState !== "ready"}
          onClick={() =>
            void run(async ({ signal, commit }) => {
              // Clear any previously displayed report even if this write's result is uncertain.
              const key = reviewAttempt(account, session, sessionStorage);
              beforeRequest();
              setView(null);
              setReceiptState("loading");
              onStateRef.current?.("loading");
              const request = await requestHumanReview(session, key, { signal }).catch((error: unknown) => {
                commit(() => {
                  setReceiptState("error");
                  onStateRef.current?.("error");
                });
                throw error;
              });
              commit(() => {
                setView({ request });
                setReceiptState("ready");
                onStateRef.current?.("ready");
                onStatusChange?.(request);
                try {
                  confirmReviewAttempt(account, session, sessionStorage);
                } catch {
                  /* Retaining a confirmed key is safe. */
                }
              });
            }, "request-review")
          }
        >
          <ShieldCheckIcon size={16} />
          <ButtonLabel>
            {view?.request ? "Request a fresh human review" : "Save human review request"}
          </ButtonLabel>
        </Button>

        <Button
          variant="neutral-light"
          appearance="ghost"
          size="md"
          className="min-h-11"
          loading={pendingAction === "refresh-review"}
          disabled={busy || receiptState === "loading"}
          onClick={() =>
            void run(async ({ signal, commit }) => {
              setReceiptState("loading");
              onStateRef.current?.("loading");
              const request = await getHumanReview(session, { signal }).catch((error: unknown) => {
                commit(() => {
                  setReceiptState("error");
                  onStateRef.current?.("error");
                });
                throw error;
              });
              commit(() => {
                setView({ request });
                setReceiptState("ready");
                onStateRef.current?.("ready");
                onStatusChange?.(request);
              });
            }, "refresh-review")
          }
        >
          <RefreshIcon size={15} />
          <ButtonLabel>Refresh review request</ButtonLabel>
        </Button>
      </div>

      {receiptState === "loading" && <p className="mt-4 text-body-sm" role="status">Checking the saved review request…</p>}
      {receiptState === "error" && <p className="mt-4 text-body-sm" role="alert">The saved review request could not be confirmed. Refresh before creating another request.</p>}
      {view && receiptState === "ready" && (
        <div className="mt-4" role="status" aria-live="polite">
          {view.request ? (
            <InlineAlert variant="info" appearance="soft" layout="vertical">
              <InlineAlertContent>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge variant="info" size="sm" />
                  <span className="text-body-sm font-semibold text-strongest">
                    {labels[view.request.status]}
                  </span>
                </div>
                <InlineAlertDescription className="line-clamp-none">
                  Saved at <time dateTime={view.request.requested_at}>{formatTimestamp(view.request.requested_at)}</time>. Human connection: not established. Notification: not dispatched. This status does not release a report.
                </InlineAlertDescription>
              </InlineAlertContent>
            </InlineAlert>
          ) : (
            <p className="text-body-sm text-placeholder">
              No customer review request is recorded for this case.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
