"use client";

import { useState } from "react";
import { RiRefreshLine, RiShieldCheckLine } from "@create-ui/assets/icons";
import { Badge } from "@/components/createui/badge";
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

export default function HumanReviewPanel({
  session,
  account,
  busy,
  run,
  beforeRequest,
}: {
  session: string;
  account: string;
  busy: boolean;
  run: (action: (task: CaseTask) => Promise<void>) => Promise<void>;
  beforeRequest: () => void;
}) {
  const [view, setView] = useState<{ request: HumanReviewRequest | null } | null>(null);

  return (
    <section className={styles.panel} aria-label="Human review request">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2>Ask for human review</h2>
        <Badge variant="neutral" appearance="outline" size="sm" shape="pill" leading={<RiShieldCheckLine />}>
          Independent approval gate
        </Badge>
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
          disabled={busy}
          onClick={() =>
            void run(async ({ signal, commit }) => {
              // Clear any previously displayed report even if this write's result is uncertain.
              beforeRequest();
              setView(null);
              const key = reviewAttempt(account, session, sessionStorage);
              const request = await requestHumanReview(session, key, { signal });
              commit(() => {
                setView({ request });
                try {
                  confirmReviewAttempt(account, session, sessionStorage);
                } catch {
                  /* Retaining a confirmed key is safe. */
                }
              });
            })
          }
        >
          <RiShieldCheckLine />
          <ButtonLabel>
            {view?.request ? "Request a fresh human review" : "Save human review request"}
          </ButtonLabel>
        </Button>

        <Button
          variant="neutral-light"
          appearance="ghost"
          size="md"
          disabled={busy}
          onClick={() =>
            void run(async ({ signal, commit }) => {
              beforeRequest();
              setView(null);
              const request = await getHumanReview(session, { signal });
              commit(() => setView({ request }));
            })
          }
        >
          <RiRefreshLine />
          <ButtonLabel>Refresh review request</ButtonLabel>
        </Button>
      </div>

      {view && (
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
                  Saved at <time dateTime={view.request.requested_at}>{view.request.requested_at}</time>. Human connection: not established. Notification: not dispatched. This status does not release a report.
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
