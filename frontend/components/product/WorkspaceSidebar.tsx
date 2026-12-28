"use client";

import Link from "next/link";
import {
  AdvisorIcon,
  FolderIcon,
  ShieldCheckIcon,
  SparkBeaconIcon,
} from "@/components/brand/AssurelyIcons";
import { formatCaseReference } from "@/lib/workspace-case";
import styles from "./WorkspaceSidebar.module.css";

export interface WorkspaceSidebarProps {
  sessionId: string;
  onNewCase: () => void;
}

/** Affect-UI-inspired Support/Workspace Sidebar with clean mobile strip fallback. */
export default function WorkspaceSidebar({
  sessionId,
  onNewCase,
}: WorkspaceSidebarProps) {
  const shortRef = sessionId ? formatCaseReference(sessionId) : "Initializing";
  const hashSuffix = sessionId ? `#${sessionId}` : "";

  return (
    <aside className={styles.sidebar} aria-label="Case tools and resources">
      <div className={styles.caseCard}>
        <span className={styles.caseLabel}>Active case</span>
        <code className={styles.caseCode}>{shortRef}</code>
        <button type="button" className={styles.newCaseBtn} onClick={onNewCase}>
          + Start new case
        </button>
      </div>

      <div className={styles.group}>
        <p className={styles.groupTitle}>Case review</p>
        <div className={styles.items}>
          <Link href={`/handoff${hashSuffix}`} prefetch={false} className={styles.item}>
            <ShieldCheckIcon size={15} aria-hidden="true" />
            <span>Review status</span>
          </Link>
          <Link href="/advisor" prefetch={false} className={styles.item}>
            <AdvisorIcon size={15} aria-hidden="true" />
            <span>Advisor gate (reviewers)</span>
          </Link>
        </div>
      </div>

      <div className={styles.group}>
        <p className={styles.groupTitle}>Resources</p>
        <div className={styles.items}>
          <Link href="/guides" className={styles.item}>
            <FolderIcon size={15} aria-hidden="true" />
            <span>Clause guides</span>
          </Link>
          <Link href="/explore" className={styles.item}>
            <FolderIcon size={15} aria-hidden="true" />
            <span>Cost explorer</span>
          </Link>
          <Link href="/billing" prefetch={false} className={styles.item}>
            <SparkBeaconIcon size={15} accent="gold" aria-hidden="true" />
            <span>Plans &amp; billing</span>
          </Link>
        </div>
      </div>

      <div className={styles.trustNote}>
        <ShieldCheckIcon size={14} accent="gold" aria-hidden="true" />
        <span>Owner-scoped · Explicit consent · Deterministic math</span>
      </div>
    </aside>
  );
}
