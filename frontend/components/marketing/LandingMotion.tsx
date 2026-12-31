"use client";

import { useEffect, useRef, type ReactNode } from "react";

const STAGGER_GROUP_SELECTOR =
  '.guidesList, .scenariosGrid, [class*="guidesList"], [class*="scenariosGrid"], [data-reveal-group]';
const REVEAL_KEYFRAMES: Keyframe[] = [
  { opacity: 0.48, transform: "translateY(14px)" },
  { opacity: 1, transform: "translateY(0)" },
];
const REVEAL_EASING = "cubic-bezier(0.23, 1, 0.32, 1)";
const REVEAL_DURATION = 460;

/** One-time, progressively enhanced reveals; content stays visible without JS. */
export default function LandingMotion({ children, className }: { children: ReactNode; className: string }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (preference.matches || !root.current) return;
    const container = root.current;
    const animations = new Set<Animation>();
    const groupNodes = new Set<Element>(container.querySelectorAll(STAGGER_GROUP_SELECTOR));
    const staggeredChildren = new Set<Element>();
    groupNodes.forEach((group) => {
      Array.from(group.children).forEach((child) => staggeredChildren.add(child));
    });

    const playReveal = (target: Element, delay = 0) => {
      const animation = target.animate(REVEAL_KEYFRAMES, {
        duration: REVEAL_DURATION,
        delay,
        easing: REVEAL_EASING,
        fill: delay > 0 ? "backwards" : "none",
      });
      animations.add(animation);
      animation.finished.then(() => animations.delete(animation)).catch(() => {});
    };

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        if (preference.matches) return;
        if (groupNodes.has(entry.target)) {
          Array.from(entry.target.children).forEach((child, idx) => {
            if (!(child instanceof HTMLElement)) return;
            playReveal(child, Math.min(idx * 45, 180));
          });
          return;
        }
        playReveal(entry.target);
      });
    }, { threshold: 0.12 });

    groupNodes.forEach((group) => observer.observe(group));
    container.querySelectorAll("[data-reveal]").forEach((node) => {
      if (groupNodes.has(node) || staggeredChildren.has(node)) return;
      observer.observe(node);
    });

    const stopMotion = () => {
      if (preference.matches) animations.forEach((animation) => animation.cancel());
    };
    preference.addEventListener("change", stopMotion);
    return () => {
      observer.disconnect();
      preference.removeEventListener("change", stopMotion);
      animations.forEach((animation) => animation.cancel());
    };
  }, []);
  return <div ref={root} className={className}>{children}</div>;
}
