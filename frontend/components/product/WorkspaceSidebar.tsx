"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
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

function isRouteActive(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

/** Affect-UI-inspired Support/Workspace Sidebar with clean mobile strip fallback. */
export default function WorkspaceSidebar({
  sessionId,
  onNewCase,
}: WorkspaceSidebarProps) {
  const pathname = usePathname() ?? "";
  const reduceMotion = useReducedMotion();
  const shortRef = sessionId ? formatCaseReference(sessionId) : "Initializing";
  const hashSuffix = sessionId ? `#${sessionId}` : "";
  const lensTransition = reduceMotion
    ? { duration: 0 }
    : { type: "spring" as const, duration: 0.24, bounce: 0 };

  const reviewItems = [
    { base: "/handoff", href: `/handoff${hashSuffix}`, label: "Review status", prefetch: false, icon: ShieldCheckIcon },
    { base: "/advisor", href: "/advisor", label: "Advisor gate (reviewers)", prefetch: false, icon: AdvisorIcon },
  ] as const;

  const resourceItems = [
    { base: "/guides", href: "/guides", label: "Clause guides", prefetch: undefined, icon: FolderIcon, accent: undefined },
    { base: "/explore", href: "/explore", label: "Cost explorer", prefetch: undefined, icon: FolderIcon, accent: undefined },
    { base: "/billing", href: "/billing", label: "Plans & billing", prefetch: false, icon: SparkBeaconIcon, accent: "gold" as const },
  ] as const;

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
          {reviewItems.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(pathname, item.base);
            return (
              <Link
                key={item.base}
                href={item.href}
                prefetch={item.prefetch}
                aria-current={active ? "page" : undefined}
                className={`${styles.item} ${active ? styles.itemActive : ""}`}
              >
                {active ? (
                  <motion.span
                    layoutId="ws-sidebar-lens"
                    aria-hidden="true"
                    className={styles.activeLens}
                    transition={lensTransition}
                  />
                ) : null}
                <Icon size={15} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>

      <div className={styles.group}>
        <p className={styles.groupTitle}>Resources</p>
        <div className={styles.items}>
          {resourceItems.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(pathname, item.base);
            return (
              <Link
                key={item.base}
                href={item.href}
                prefetch={item.prefetch}
                aria-current={active ? "page" : undefined}
                className={`${styles.item} ${active ? styles.itemActive : ""}`}
              >
                {active ? (
                  <motion.span
                    layoutId="ws-sidebar-lens"
                    aria-hidden="true"
                    className={styles.activeLens}
                    transition={lensTransition}
                  />
                ) : null}
                <Icon size={15} accent={item.accent} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>

      <div className={styles.trustNote}>
        <ShieldCheckIcon size={14} accent="gold" aria-hidden="true" />
        <span>Owner-scoped · Explicit consent · Deterministic math</span>
      </div>
    </aside>
  );
}
