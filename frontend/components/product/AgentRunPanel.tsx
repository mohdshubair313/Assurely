"use client";

import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  FileClauseIcon,
  LayersIcon,
  SearchLensIcon,
  ShieldCheckIcon,
} from "@/components/brand/AssurelyIcons";
import type { Report, ReportStatus } from "@/lib/api-client";
import styles from "./AgentRunPanel.module.css";

export interface AgentRunPanelProps {
  busy: boolean;
  sessionId: string;
  processingAllowed: boolean;
  reply: string;
  missing: string[];
  notification: string;
  status: ReportStatus | null;
  report: Report | null;
}

/**
 * Affect-UI-inspired Agent Run + Chat Progress + Activity Log view.
 * Strictly reflects observed client/API state — never fabricates tool results,
 * vector scores, or hidden held report contents.
 */
export default function AgentRunPanel({
  busy,
  sessionId,
  processingAllowed,
  reply,
  missing,
  notification,
  status,
  report,
}: AgentRunPanelProps) {
  const hasOutput = Boolean(reply || report || status || missing.length > 0);
  const held = status ? status.delivery_hold : Boolean(reply && !report);
  const citationCount =
    report?.sentences?.reduce((acc, s) => acc + (s.citations?.length ?? 0), 0) ?? 0;

  const stages = [
    {
      id: "validate",
      label: "Input & consent",
      detail: processingAllowed ? "Processing consent confirmed" : "Awaiting explicit consent",
      state: processingAllowed ? "done" : busy ? "active" : "idle",
      icon: ShieldCheckIcon,
    },
    {
      id: "terms",
      label: "Deterministic lookup",
      detail: "Verified policy rules & explicit scenario checks",
      state: busy ? "active" : hasOutput ? "done" : "idle",
      icon: LayersIcon,
    },
    {
      id: "retrieval",
      label: "Clause wording",
      detail: report ? `${citationCount} citation${citationCount === 1 ? "" : "s"} attached` : "Passage lookup for wording only",
      state: busy ? "pending" : report ? "done" : hasOutput ? "held" : "idle",
      icon: SearchLensIcon,
    },
    {
      id: "guardrail",
      label: "Compliance gate",
      detail: held
        ? "Held for review — delivery paused"
        : report
          ? "Report available with citations"
          : "Checks source & verification date",
      state: busy ? "pending" : held ? "held" : report ? "done" : "idle",
      icon: FileClauseIcon,
    },
  ] as const;

  const logs: { time: string; label: string; state: "ok" | "held" | "pending" }[] = [];
  if (sessionId) {
    logs.push({ time: "case", label: `Session bound (${sessionId.slice(0, 8)}…)`, state: "ok" });
  }
  logs.push({
    time: "consent",
    label: processingAllowed ? "Processing permission enabled" : "Processing permission not granted yet",
    state: processingAllowed ? "ok" : "pending",
  });
  if (busy) {
    logs.push({ time: "live", label: "Waiting for deterministic graph response…", state: "pending" });
  }
  if (missing.length > 0) {
    logs.push({ time: "fields", label: `Missing inputs: ${missing.join(", ")}`, state: "held" });
  }
  if (status) {
    logs.push({
      time: "gate",
      label: status.delivery_hold
        ? "Held for review before release"
        : "Report released for display",
      state: status.delivery_hold ? "held" : "ok",
    });
  }
  if (report) {
    logs.push({
      time: "report",
      label: `${report.sentences?.length ?? 0} cited statement(s), ${citationCount} source reference(s)`,
      state: "ok",
    });
  }
  if (notification && notification !== "none") {
    logs.push({ time: "notify", label: `Notification state: ${notification}`, state: "ok" });
  }

  return (
    <section className={styles.runCard} aria-label="Agent execution status">
      <div className={styles.runHead}>
        <div className={styles.runTitleGroup}>
          <span className={styles.runKicker}>
            <span aria-hidden="true" />
            Agent Run · Deterministic Pipeline
          </span>
          <strong className={styles.runStatusText}>
            {busy
              ? "Running checks on your question…"
              : held
                ? "Response held for review"
                : report
                  ? "Cited report released"
                  : reply
                    ? "Reply received (no released report)"
                    : "Ready for your question"}
          </strong>
        </div>
        <span
          className={`${styles.stateBadge} ${
            busy
              ? styles.badgeActive
              : held
                ? styles.badgeHeld
                : report
                  ? styles.badgeDone
                  : styles.badgeIdle
          }`}
        >
          {busy ? "In progress" : held ? "Held" : report ? "Verified" : "Idle"}
        </span>
        {busy ? <span className={styles.runShimmer} aria-hidden="true" /> : null}
      </div>

      {/* Chat-Progress pipeline bar */}
      <ol className={styles.stageGrid} aria-label="Pipeline stages">
        {stages.map((stage) => {
          const Icon = stage.icon;
          return (
            <li
              key={stage.id}
              className={`${styles.stageItem} ${styles[`stage_${stage.state}`]}`}
            >
              <span className={styles.stageIcon} aria-hidden="true">
                {stage.state === "done" ? (
                  <CheckIcon size={13} />
                ) : stage.state === "held" ? (
                  <AlertIcon size={13} />
                ) : stage.state === "active" ? (
                  <ClockIcon size={13} />
                ) : (
                  <Icon size={13} />
                )}
              </span>
              <div className={styles.stageCopy}>
                <strong>{stage.label}</strong>
                <span>{stage.detail}</span>
              </div>
            </li>
          );
        })}
      </ol>

      {/* Collapsible Agent Activity Log */}
      <details className={styles.logDetails}>
        <summary className={styles.logSummary}>
          <span>Activity log ({logs.length} observed events)</span>
          <span className={styles.logHint}>Deterministic trace</span>
        </summary>
        <ul className={styles.logList}>
          {logs.map((entry, idx) => (
            <li key={`${entry.time}-${idx}`} className={styles.logRow}>
              <code className={styles.logTag}>{entry.time}</code>
              <span className={styles.logText}>{entry.label}</span>
              <span className={`${styles.logState} ${styles[`log_${entry.state}`]}`}>
                {entry.state === "ok" ? "Recorded" : entry.state === "held" ? "Attention" : "Pending"}
              </span>
            </li>
          ))}
        </ul>
        <details className={styles.techDetails}>
          <summary className={styles.techSummary}>Technical details</summary>
          <p className={styles.techCopy}>
            Deterministic rule source: <code>policy_terms</code>. Delivery hold:{" "}
            <code>{String(Boolean(status ? status.delivery_hold : held))}</code>.
            {status ? <> Turn status: <code>{status.status}</code>.</> : null}
          </p>
        </details>
      </details>
    </section>
  );
}
