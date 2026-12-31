"use client";

import type { MouseEvent } from "react";
import styles from "./ThemeToggle.module.css";

type ViewTransitionLike = {
  ready: Promise<void>;
  finished?: Promise<void>;
};

function applyTheme(next: "light" | "dark") {
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("assurely-theme", next);
  } catch {
    /* Theme works without storage. */
  }
}

export default function ThemeToggle() {
  function toggleTheme(event: MouseEvent<HTMLButtonElement>) {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const doc = document as Document & {
      startViewTransition?: (callback: () => void) => ViewTransitionLike;
    };

    if (!doc.startViewTransition || reduce) {
      applyTheme(next);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    let transition: ViewTransitionLike;
    try {
      transition = doc.startViewTransition(() => {
        applyTheme(next);
      });
    } catch {
      applyTheme(next);
      return;
    }

    transition.ready
      .then(() => {
        root.animate(
          { opacity: [1, 1], mixBlendMode: "normal" },
          {
            duration: 380,
            easing: "cubic-bezier(0.23, 1, 0.32, 1)",
            pseudoElement: "::view-transition-old(root)",
          },
        );
        root.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${radius}px at ${x}px ${y}px)`,
            ],
            opacity: [1, 1],
            mixBlendMode: "normal",
          },
          {
            duration: 380,
            easing: "cubic-bezier(0.23, 1, 0.32, 1)",
            pseudoElement: "::view-transition-new(root)",
          },
        );
      })
      .catch(() => {
        /* View transition cancelled or unsupported pseudo-element. */
      });
  }

  return (
    <button
      type="button"
      className={`theme-toggle ${styles.toggle}`}
      onClick={toggleTheme}
      aria-label="Toggle color theme"
      title="Switch light / dark appearance"
    >
      <svg
        className={`${styles.icon} ${styles.iconSun}`}
        width={18}
        height={18}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2.5 12h2M19.5 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
      <svg
        className={`${styles.icon} ${styles.iconMoon}`}
        width={18}
        height={18}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20 14A9 9 0 0 1 10 4a9 9 0 1 0 10 10Z" />
      </svg>
    </button>
  );
}
