"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRightIcon, BookOpenIcon, ShieldCheckIcon } from "@/components/brand/AssurelyIcons";
import { WordPill } from "@/components/ui/EditorialText";
import styles from "./ClauseVisualizer.module.css";

const ROOM_FACTOR_OPTIONS = [
  { multiplier: 1, label: "Within limit", short: "1×", note: "Selected room matches your eligible limit" },
  { multiplier: 1.5, label: "1.5× limit", short: "1.5×", note: "Moderate upgrade above eligible room tariff" },
  { multiplier: 2, label: "2× limit", short: "2×", note: "Double the eligible room tariff" },
] as const;

/** Clearly labelled educational concept simulator — never an insurer quote or verified policy figure. */
export default function ClauseVisualizer() {
  const [stepIndex, setStepIndex] = useState(1);
  const [proportionateOn, setProportionateOn] = useState(true);

  const selected = ROOM_FACTOR_OPTIONS[stepIndex];
  const factor = Math.min(1, 1 / selected.multiplier);

  // Normalized educational units summing to 100 baseline units (no fake rupee/insurer quotes).
  const roomUnits = 20;
  const linkedUnits = 55;
  const fixedUnits = 25;

  const roomCovered = roomUnits * factor;
  const linkedCovered = proportionateOn ? linkedUnits * factor : linkedUnits;
  const fixedCovered = fixedUnits;

  const totalCovered = Math.round(roomCovered + linkedCovered + fixedCovered);
  const totalOutOfPocket = 100 - totalCovered;

  const rows = [
    {
      name: "Hospital room charge",
      detail: selected.multiplier === 1 ? "Matches eligible limit" : `Scaled to ${Math.round(factor * 100)}%`,
      coveredPct: Math.round((roomCovered / roomUnits) * 100),
      share: Math.round(roomCovered),
      base: roomUnits,
    },
    {
      name: "Linked doctor & OT fees",
      detail: proportionateOn
        ? selected.multiplier === 1
          ? "No scaling applied"
          : `Proportionate deduction active (${Math.round(factor * 100)}%)`
        : "No proportionate scaling clause",
      coveredPct: Math.round((linkedCovered / linkedUnits) * 100),
      share: Math.round(linkedCovered),
      base: linkedUnits,
    },
    {
      name: "Fixed medicines & consumables",
      detail: "Conceptually unscaled in this example",
      coveredPct: 100,
      share: fixedUnits,
      base: fixedUnits,
    },
  ];

  return (
    <section className={styles.section} id="clause-simulator" aria-labelledby="simulator-heading">
      <div className={styles.card} data-reveal>
        <div className={styles.head}>
          <div>
            <p className={styles.kicker}>
              <span aria-hidden="true" />
              INTERACTIVE CONCEPT LAB
            </p>
            <h2 id="simulator-heading" className={styles.heading}>
              See why one <WordPill tone="navy">clause</WordPill>
              <br />
              <em>changes the whole bill.</em>
            </h2>
            <p className={styles.lede}>
              Slide the room category below to see how proportionate deduction can ripple across
              linked charges — using normalized units only, never an insurer quote.
            </p>
          </div>
          <span className={styles.goldTag}>Illustrative concept</span>
        </div>

        <div className={styles.grid}>
          {/* Controls */}
          <div className={styles.controls}>
            <fieldset className={styles.fieldset}>
              <legend className={styles.controlLabel}>Room choice relative to limit</legend>
              <div className={styles.optionRow}>
                {ROOM_FACTOR_OPTIONS.map((opt, idx) => {
                  const active = idx === stepIndex;
                  return (
                    <button
                      key={opt.short}
                      type="button"
                      className={`${styles.optionBtn} ${active ? styles.optionBtnActive : ""}`}
                      aria-pressed={active}
                      onClick={() => setStepIndex(idx)}
                    >
                      <span className={styles.optionShort}>{opt.short}</span>
                      <span className={styles.optionLabel}>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className={styles.optionNote}>{selected.note}.</p>
            </fieldset>

            <div className={styles.toggleRow}>
              <div>
                <p className={styles.controlLabel}>Proportionate deduction clause</p>
                <p className={styles.optionNote}>
                  {proportionateOn
                    ? "On — linked doctor & OT charges scale with the room ratio."
                    : "Off — only the room tariff difference applies."}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={proportionateOn}
                aria-label="Toggle proportionate deduction clause"
                className={styles.switchTrack}
                onClick={() => setProportionateOn((v) => !v)}
              >
                <span className={`${styles.switchPill} ${proportionateOn ? styles.switchOn : ""}`}>
                  <span className={styles.switchThumb} />
                </span>
              </button>
            </div>

            <div className={styles.formulaBox}>
              <span className={styles.formulaLabel}>TRANSPARENT RATIO</span>
              <code>
                Eligible ÷ Selected = 1 ÷ {selected.multiplier} = {Math.round(factor * 100)}%
              </code>
              <span className={styles.formulaSub}>
                Always confirm the exact clause wording inside your own policy PDF and CIS.
              </span>
            </div>
          </div>

          {/* Live animated visual split */}
          <div className={styles.visual} aria-live="polite">
            <div className={styles.summaryNumbers}>
              <div>
                <span className={styles.metricTag}>Illustrative insured share</span>
                <strong className={styles.metricBlue}>{totalCovered}%</strong>
              </div>
              <div className={styles.summaryDivider} aria-hidden="true" />
              <div>
                <span className={styles.metricTag}>Illustrative your share</span>
                <strong className={styles.metricGold}>{totalOutOfPocket}%</strong>
              </div>
            </div>

            <div className={styles.stackedBar} role="img" aria-label={`Illustrative split: ${totalCovered}% insured share and ${totalOutOfPocket}% out-of-pocket share`}>
              <span
                className={styles.barInsured}
                style={{ transform: `scaleX(${totalCovered / 100})` }}
              />
            </div>

            <div className={styles.legendRow}>
              <span className={styles.legendItem}>
                <ShieldCheckIcon size={14} accent="sky" />
                Insured share ({totalCovered} of 100 units)
              </span>
              <span className={styles.legendItem}>
                <BookOpenIcon size={14} accent="gold" />
                Out-of-pocket share ({totalOutOfPocket} of 100 units)
              </span>
            </div>

            <ul className={styles.breakdown}>
              {rows.map((row) => (
                <li key={row.name} className={styles.breakdownRow}>
                  <div className={styles.breakdownTop}>
                    <span>{row.name}</span>
                    <span className={styles.breakdownMeta}>{row.detail}</span>
                  </div>
                  <div className={styles.miniTrack}>
                    <span
                      className={styles.miniFill}
                      style={{ transform: `scaleX(${row.coveredPct / 100})` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className={styles.footer}>
          <p>
            Illustrative educational example only. No policy document, insurer limit, or verified
            amount is represented.
          </p>
          <div className={styles.actions}>
            <Link href="/workspace" prefetch={false} className={styles.linkPrimary}>
              Check your own PDF
              <ArrowRightIcon size={15} />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
