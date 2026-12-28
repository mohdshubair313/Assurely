import type { ReactNode } from "react";
import styles from "./EditorialText.module.css";

export type EditorialTone = "gold" | "sky" | "navy" | "cream";

/** Tactile solid pill highlight behind a single key headline word (inspired by editorial display type). */
export function WordPill({
  children,
  tone = "navy",
  tilt = true,
}: {
  children: ReactNode;
  tone?: EditorialTone;
  tilt?: boolean;
}) {
  return (
    <span className={`${styles.pill} ${styles[`pill_${tone}`]} ${tilt ? styles.pillTilt : ""}`}>
      {children}
    </span>
  );
}

/** Hand-drawn SVG oval loop wrapped around a headline word or phrase. */
export function HandLoop({
  children,
  tone = "gold",
}: {
  children: ReactNode;
  tone?: "gold" | "sky";
}) {
  return (
    <span className={styles.loopWrap}>
      <span className={styles.loopText}>{children}</span>
      <svg
        viewBox="0 0 220 82"
        preserveAspectRatio="none"
        aria-hidden="true"
        className={`${styles.loopSvg} ${tone === "sky" ? styles.strokeSky : styles.strokeGold}`}
      >
        <path
          d="M18 46C12 20 62 7 118 8C178 9 211 22 206 44C201 66 154 75 104 74C52 73 12 64 26 32"
          fill="none"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** Organic curved marker underline underneath a key headline phrase. */
export function HandUnderline({
  children,
  tone = "gold",
}: {
  children: ReactNode;
  tone?: "gold" | "sky";
}) {
  return (
    <span className={styles.underlineWrap}>
      <span className={styles.underlineText}>{children}</span>
      <svg
        viewBox="0 0 220 22"
        preserveAspectRatio="none"
        aria-hidden="true"
        className={`${styles.underlineSvg} ${tone === "sky" ? styles.strokeSky : styles.strokeGold}`}
      >
        <path
          d="M4 15C52 6 140 5 216 14"
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

/** Soft translucent marker-wash shading behind a phrase. */
export function TextHighlight({
  children,
  tone = "gold",
}: {
  children: ReactNode;
  tone?: "gold" | "sky";
}) {
  return (
    <span className={`${styles.highlight} ${tone === "sky" ? styles.highlightSky : styles.highlightGold}`}>
      {children}
    </span>
  );
}
