"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./ReadingProgressPill.module.css";

const RING_RADIUS = 10;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

interface CachedHeading {
  label: string;
  offsetTop: number;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Refracted-glass floating reading progress pill that reads section headings
 * directly from the target article container and caches layout metrics in
 * ResizeObserver so scroll updates stay off the layout path.
 */
export default function ReadingProgressPill({
  targetSelector = "article",
}: {
  targetSelector?: string;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const progressCircleRef = useRef<SVGCircleElement>(null);
  const pctRef = useRef<HTMLSpanElement>(null);
  const [activeLabel, setActiveLabel] = useState("Overview");

  useEffect(() => {
    const button = buttonRef.current;
    const target = document.querySelector<HTMLElement>(targetSelector);
    if (!button || !target) return;

    let articleTop = 0;
    let articleHeight = 1;
    let viewportHeight = window.innerHeight || 1;
    let headings: CachedHeading[] = [];
    let rafId: number | null = null;
    let lastVisible = false;
    let lastLabel = "Overview";

    const updateProgress = () => {
      rafId = null;
      const scrollY = window.scrollY;
      const span = Math.max(1, articleHeight - viewportHeight * 0.72);
      const raw = (scrollY - Math.max(0, articleTop - 40)) / span;
      const progress = clamp01(raw);
      const visible = scrollY > 120 || progress > 0.03;

      if (visible !== lastVisible) {
        lastVisible = visible;
        button.setAttribute("data-visible", visible ? "true" : "false");
        button.tabIndex = visible ? 0 : -1;
      }

      if (progressCircleRef.current) {
        progressCircleRef.current.style.strokeDashoffset = String(
          RING_CIRCUMFERENCE * (1 - progress)
        );
      }

      if (pctRef.current) {
        pctRef.current.textContent = `${Math.round(progress * 100)}%`;
      }

      let nextLabel = headings[0]?.label ?? "Overview";
      const probe = scrollY + viewportHeight * 0.34;
      for (let i = 0; i < headings.length; i++) {
        if (headings[i].offsetTop <= probe) {
          nextLabel = headings[i].label;
        } else {
          break;
        }
      }

      if (scrollY < articleTop + 120 && headings.length > 0) {
        nextLabel = headings[0].label;
      }

      if (nextLabel !== lastLabel) {
        lastLabel = nextLabel;
        setActiveLabel(nextLabel);
      }
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateProgress);
    };

    const measure = () => {
      viewportHeight = window.innerHeight || 1;
      const scrollY = window.scrollY;
      const rect = target.getBoundingClientRect();
      articleTop = rect.top + scrollY;
      articleHeight = Math.max(1, rect.height);

      const nodes = target.querySelectorAll<HTMLElement>("h2, h3");
      const nextHeadings: CachedHeading[] = [];
      nodes.forEach((node) => {
        const text = node.textContent?.trim();
        if (!text) return;
        const nodeRect = node.getBoundingClientRect();
        nextHeadings.push({
          label: text,
          offsetTop: nodeRect.top + scrollY,
        });
      });
      headings = nextHeadings;
      scheduleUpdate();
    };

    measure();

    const resizeObserver = new ResizeObserver(() => {
      measure();
    });
    resizeObserver.observe(target);
    resizeObserver.observe(document.documentElement);

    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", measure, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", measure);
    };
  }, [targetSelector]);

  const handleBackUp = () => {
    const prefersReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    window.scrollTo({
      top: 0,
      behavior: prefersReduced ? "auto" : "smooth",
    });
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      className={styles.pill}
      data-visible="false"
      tabIndex={-1}
      aria-label="Reading progress — back to top"
      onClick={handleBackUp}
    >
      <svg className={styles.ring} viewBox="0 0 26 26" aria-hidden="true">
        <circle className={styles.ringTrack} cx="13" cy="13" r={RING_RADIUS} />
        <circle
          ref={progressCircleRef}
          className={styles.ringProgress}
          cx="13"
          cy="13"
          r={RING_RADIUS}
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE}
        />
      </svg>
      <span className={styles.label}>{activeLabel}</span>
      <span className={styles.meta}>
        <span ref={pctRef}>0%</span>
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6 9.5V2.5M6 2.5L3 5.5M6 2.5L9 5.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </button>
  );
}
