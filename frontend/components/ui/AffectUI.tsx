"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  AdvisorIcon,
  AlertIcon,
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  ExternalLinkIcon,
  FileClauseIcon,
  ShieldCheckIcon,
  VoiceWaveIcon,
} from "@/components/brand/AssurelyIcons";
import styles from "./AffectUI.module.css";

/** Single-file Affect-UI-inspired components tailored for AI/agent citations, sources, traces, and approval gates. */

export interface CitationChipProps {
  label: string;
  page?: number;
  lastVerified?: string;
  href?: string;
  tone?: "verified" | "pending" | "neutral";
}

/** Compact inline citation chip inspired by affectUI RAG citation pills. */
export function CitationChip({
  label,
  page,
  lastVerified,
  href,
  tone = "neutral",
}: CitationChipProps) {
  const toneClass =
    tone === "verified"
      ? styles.chipVerified
      : tone === "pending"
        ? styles.chipPending
        : styles.chipNeutral;
  const content = (
    <>
      <FileClauseIcon size={12} aria-hidden="true" />
      <span className={styles.chipLabel}>{label}</span>
      {typeof page === "number" && <span className={styles.chipMeta}>p.{page}</span>}
      {lastVerified && <span className={styles.chipDate}>{lastVerified}</span>}
      {href && <ExternalLinkIcon size={11} aria-hidden="true" />}
    </>
  );

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`${styles.citationChip} ${toneClass} ${styles.citationLink}`}
      >
        {content}
      </a>
    );
  }
  return <span className={`${styles.citationChip} ${toneClass}`}>{content}</span>;
}

export interface SourceCardProps {
  eyebrow?: string;
  title: string;
  description: string;
  meta?: string;
  verifiedDate?: string;
  href: string;
  external?: boolean;
  actionLabel?: string;
}

/** Editorial source / guide / link card inspired by affectUI source cards. */
export function SourceCard({
  eyebrow,
  title,
  description,
  meta,
  verifiedDate,
  href,
  external = false,
  actionLabel = "Read source",
}: SourceCardProps) {
  const body = (
    <>
      <div className={styles.sourceCardTop}>
        {eyebrow && <span className={styles.sourceEyebrow}>{eyebrow}</span>}
        {meta && (
          <span className={styles.sourceMeta}>
            <ClockIcon size={12} aria-hidden="true" />
            {meta}
          </span>
        )}
      </div>
      <h3 className={styles.sourceTitle}>{title}</h3>
      <p className={styles.sourceDesc}>{description}</p>
      <div className={styles.sourceFoot}>
        <span className={styles.sourceAction}>
          {actionLabel}
          {external ? <ExternalLinkIcon size={13} aria-hidden="true" /> : <ArrowRightIcon size={14} aria-hidden="true" />}
        </span>
        {verifiedDate && <span className={styles.sourceVerified}>Checked {verifiedDate}</span>}
      </div>
    </>
  );

  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={styles.sourceCard}>
        {body}
      </a>
    );
  }
  return (
    <Link href={href} className={styles.sourceCard}>
      {body}
    </Link>
  );
}

export type AgentTraceStatus = "done" | "active" | "held" | "pending";

export interface AgentTraceStep {
  id: string;
  stage: string;
  title: string;
  detail: string;
  status: AgentTraceStatus;
  meta?: string;
  icon?: ReactNode;
}

/** Vertical agent execution trace inspired by affectUI run-plan & trace views. */
export function AgentStepTrace({
  steps,
  ariaLabel = "Workflow trace",
}: {
  steps: readonly AgentTraceStep[];
  ariaLabel?: string;
}) {
  return (
    <ol className={styles.traceList} aria-label={ariaLabel}>
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        return (
          <li
            key={step.id}
            className={`${styles.traceItem} ${styles[`trace_${step.status}`]}`}
          >
            <div className={styles.traceRail} aria-hidden="true">
              <span className={styles.traceNode}>
                {step.icon ??
                  (step.status === "done" ? (
                    <CheckIcon size={13} />
                  ) : step.status === "held" ? (
                    <AlertIcon size={13} />
                  ) : step.status === "active" ? (
                    <VoiceWaveIcon size={13} />
                  ) : (
                    <span>{String(index + 1).padStart(2, "0")}</span>
                  ))}
              </span>
              {!isLast && <span className={styles.traceConnector} />}
            </div>
            <div className={styles.traceCard}>
              <div className={styles.traceHead}>
                <span className={styles.traceStage}>{step.stage}</span>
                {step.meta && <span className={styles.traceMeta}>{step.meta}</span>}
              </div>
              <h3 className={styles.traceTitle}>{step.title}</h3>
              <p className={styles.traceDetail}>{step.detail}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export interface ApprovalGateCardProps {
  tone?: "held" | "verified" | "consent" | "advisory";
  badge: string;
  title: string;
  description: string;
  children?: ReactNode;
  footer?: ReactNode;
}

/** Human-in-the-loop approval & consent gate card inspired by affectUI approval gates. */
export function ApprovalGateCard({
  tone = "advisory",
  badge,
  title,
  description,
  children,
  footer,
}: ApprovalGateCardProps) {
  const Icon =
    tone === "verified"
      ? ShieldCheckIcon
      : tone === "held"
        ? AlertIcon
        : tone === "consent"
          ? ShieldCheckIcon
          : AdvisorIcon;

  return (
    <section className={`${styles.gateCard} ${styles[`gate_${tone}`]}`}>
      <div className={styles.gateHead}>
        <span className={styles.gateBadge}>
          <Icon size={13} aria-hidden="true" />
          {badge}
        </span>
      </div>
      <h3 className={styles.gateTitle}>{title}</h3>
      <p className={styles.gateDesc}>{description}</p>
      {children && <div className={styles.gateBody}>{children}</div>}
      {footer && <div className={styles.gateFooter}>{footer}</div>}
    </section>
  );
}

export interface AnswerBlockProps {
  status: "verified" | "held" | "simulation";
  label: string;
  children: ReactNode;
  citations?: ReactNode;
  footer?: ReactNode;
}

/** Structured AI/agent answer container inspired by affectUI answer blocks with integrated citations. */
export function AnswerBlock({
  status,
  label,
  children,
  citations,
  footer,
}: AnswerBlockProps) {
  return (
    <article className={`${styles.answerBlock} ${styles[`answer_${status}`]}`}>
      <header className={styles.answerHead}>
        <span className={styles.answerBar} aria-hidden="true" />
        <span className={styles.answerLabel}>{label}</span>
      </header>
      <div className={styles.answerBody}>{children}</div>
      {citations && <div className={styles.answerCitations}>{citations}</div>}
      {footer && <footer className={styles.answerFooter}>{footer}</footer>}
    </article>
  );
}
