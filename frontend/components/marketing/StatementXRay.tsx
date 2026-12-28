"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  FileClauseIcon,
  SearchLensIcon,
} from "@/components/brand/AssurelyIcons";
import { AnswerBlock, CitationChip } from "@/components/ui/AffectUI";
import styles from "./LandingExperience.module.css";

const STATEMENTS = [
  {
    id: "day-one",
    chip: "“Covered from day one”",
    heard: "“Everything is covered right from the day your policy starts.”",
    clause: "Initial, specific-ailment, and pre-existing disease waiting-period clauses",
    checks: [
      "Whether accidents vs illnesses follow separate initial waiting clocks",
      "The named list of specific ailments excluded during early policy years",
      "Verified member inception date from the policy schedule or endorsement",
    ],
    guideHref: "/guides/waiting-periods",
    guideLabel: "Waiting periods guide",
  },
  {
    id: "no-cap",
    chip: "“No room-rent limit”",
    heard: "“Pick any room category — there is zero room-rent cap on this plan.”",
    clause: "Room-category definition, ICU sub-limit, and proportionate deduction wording",
    checks: [
      "Whether single private AC, deluxe, or suite rooms carry separate wording",
      "If any proportionate deduction scales linked surgeon or OT charges",
      "Exact Customer Information Sheet (CIS) summary cross-checked to wording",
    ],
    guideHref: "/guides/room-rent-deduction",
    guideLabel: "Room-rent guide",
  },
  {
    id: "auto-port",
    chip: "“Old waiting carries over”",
    heard: "“Switch now and all your old waiting periods automatically carry over.”",
    clause: "Portability underwriting acceptance and continuity-credit endorsement",
    checks: [
      "Whether continuity credit is written on the newly issued policy schedule",
      "How newly added sum-insured amounts or riders are treated separately",
      "Confirmation that prior policy stays active until new policy issuance",
    ],
    guideHref: "/guides/portability",
    guideLabel: "Portability guide",
  },
] as const;

export default function StatementXRay() {
  const [selectedId, setSelectedId] = useState<string>(STATEMENTS[0].id);
  const current = STATEMENTS.find((item) => item.id === selectedId) ?? STATEMENTS[0];

  return (
    <div className={styles.xrayWrap}>
      <div className={styles.xrayHeader}>
        <span className={styles.goldPill}>
          <SearchLensIcon size={14} accent="gold" />
          Statement X-Ray
        </span>
        <span className={styles.xrayMeta}>Click a statement</span>
      </div>

      <div className={styles.xrayChips} role="tablist" aria-label="Sample statements to inspect">
        {STATEMENTS.map((item) => {
          const active = item.id === selectedId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`${styles.xrayChip} ${active ? styles.xrayChipActive : ""}`}
              onClick={() => setSelectedId(item.id)}
            >
              {item.chip}
            </button>
          );
        })}
      </div>

      <div key={current.id} role="tabpanel" aria-live="polite">
        <AnswerBlock
          status="held"
          label="Needs wording verification"
          citations={
            <>
              <CitationChip tone="pending" label="Source wording: Not supplied" />
              <CitationChip tone="neutral" label={current.guideLabel} />
            </>
          }
          footer={
            <div className={styles.xrayActions} style={{ marginTop: 0 }}>
              <Link href="/workspace" prefetch={false} className={styles.xrayPrimary}>
                Test your own statement
                <ArrowRightIcon size={15} />
              </Link>
              <Link href={current.guideHref} className={styles.xraySecondary}>
                {current.guideLabel}
              </Link>
            </div>
          }
        >
          <p className={styles.xrayLabel} style={{ marginTop: 0 }}>WHAT YOU HEARD</p>
          <blockquote className={styles.xrayQuote}>{current.heard}</blockquote>

          <p className={styles.xrayLabel} style={{ marginTop: 18 }}>
            CLAUSE TO CHECK FIRST
          </p>
          <p className={styles.xrayClause}>
            <FileClauseIcon size={16} accent="sky" />
            <span>{current.clause}</span>
          </p>

          <ul className={styles.xrayChecks}>
            {current.checks.map((line, i) => (
              <li key={line}>
                <span>{String(i + 1).padStart(2, "0")}</span>
                {line}
              </li>
            ))}
          </ul>
        </AnswerBlock>
      </div>
    </div>
  );
}
