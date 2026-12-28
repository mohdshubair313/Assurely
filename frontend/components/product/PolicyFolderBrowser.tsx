"use client";

import {
  FileClauseIcon,
  FolderIcon,
  ShieldCheckIcon,
} from "@/components/brand/AssurelyIcons";
import { Button, ButtonLabel } from "@/components/createui/button";
import type { PrivatePolicy } from "@/lib/private-policy-api";
import styles from "./PolicyFolderBrowser.module.css";

const REVIEW_STATE_LABELS: Record<string, string> = {
  approved: "Approved",
  assigned: "In review",
  pending: "Review requested",
  revoked: "Approval withdrawn",
};

/** Affect-UI-inspired folder view for a user's private uploaded policy PDFs. */
export default function PolicyFolderBrowser({
  policies,
  selectedId,
  onSelect,
  onLoad,
  loading = false,
  disabled = false,
}: {
  policies: PrivatePolicy[];
  selectedId: string;
  onSelect: (policyId: string) => void;
  onLoad?: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  if (policies.length === 0) {
    return (
      <div className={styles.emptyFolder}>
        <FolderIcon size={24} accent="gold" aria-hidden="true" />
        <div className={styles.emptyFolderCopy}>
          <strong>No policy folders loaded yet</strong>
          <p>Create a private policy record below, or choose Load my policies to check for saved folders on this account.</p>
          {onLoad && (
            <div className={styles.emptyFolderAction}>
              <Button
                type="button"
                variant="neutral-light"
                appearance="outline"
                size="md"
                className="min-h-11"
                disabled={disabled}
                loading={loading}
                onClick={onLoad}
              >
                <FolderIcon size={15} />
                <ButtonLabel>Load my policies</ButtonLabel>
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.browser} aria-label="Your policy folders">
      <div className={styles.browserHead}>
        <span className={styles.browserTitle}>
          <FolderIcon size={15} accent="gold" aria-hidden="true" />
          Policy folders ({policies.length})
        </span>
        <span className={styles.browserMeta}>Private to your account</span>
      </div>

      <div className={styles.folderGrid} role="list">
        {policies.map((item) => {
          const active = item.id === selectedId;
          const readyCount = item.documents.filter((doc) => doc.state === "ready").length;
          const hasWording = item.documents.some((doc) => doc.kind === "wording");
          const hasSchedule = item.documents.some((doc) => doc.kind === "schedule");
          const rawReviewState = item.review?.state;
          const reviewState = rawReviewState
            ? (REVIEW_STATE_LABELS[rawReviewState] ?? "Review pending")
            : "Not reviewed yet";
          return (
            <div key={item.id} role="listitem">
            <button
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onSelect(item.id)}
              className={`${styles.folderCard} ${active ? styles.folderCardActive : ""}`}
            >
              <div className={styles.folderTab} aria-hidden="true" />
              <div className={styles.folderBody}>
                <div className={styles.folderRow}>
                  <FolderIcon size={18} accent={active ? "gold" : "sky"} aria-hidden="true" />
                  <span className={styles.docCount}>
                    {item.documents.length} PDF{item.documents.length === 1 ? "" : "s"}
                  </span>
                </div>
                <strong className={styles.folderName}>{item.name}</strong>
                <div className={styles.chips}>
                  <span className={hasWording ? styles.chipReady : styles.chipMuted}>
                    <FileClauseIcon size={11} aria-hidden="true" />
                    Wording
                  </span>
                  <span className={hasSchedule ? styles.chipReady : styles.chipMuted}>
                    <FileClauseIcon size={11} aria-hidden="true" />
                    Schedule
                  </span>
                </div>
                <div className={styles.folderFoot}>
                  <span>{readyCount} ready</span>
                  <span className={styles.reviewPill}>
                    <ShieldCheckIcon size={11} aria-hidden="true" />
                    {reviewState}
                  </span>
                </div>
              </div>
            </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
