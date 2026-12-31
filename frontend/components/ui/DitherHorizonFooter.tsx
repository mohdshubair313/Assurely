"use client";

import { useEffect, useRef } from "react";
import styles from "./DitherHorizonFooter.module.css";

// Standard 8x8 Bayer ordered-dither threshold matrix normalized to [0, 1).
const BAYER_8X8 = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => v / 64);

const BUFFER_SCALE = 2; // 1 buffer pixel per 2 CSS pixels (crisp pixelated ridges)

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function readIsDarkTheme(): boolean {
  const root = document.documentElement;
  const theme = root.getAttribute("data-theme");
  if (theme === "dark") return true;
  if (theme === "light") return false;
  if (root.classList.contains("dark")) return true;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

// Layered valley silhouettes normalized to [0, 1] from the top edge.
function ridgeBack(u: number): number {
  const raw =
    0.29 +
    0.15 * Math.sin(u * 6.0 + 0.55) +
    0.08 * Math.sin(u * 13.4 + 2.1) +
    0.035 * Math.cos(u * 23.0 + 0.8);
  return Math.max(0.12, Math.min(0.68, raw));
}

function ridgeFront(u: number): number {
  const raw =
    0.55 +
    0.12 * Math.sin(u * 4.9 + 2.4) +
    0.065 * Math.sin(u * 11.8 + 0.65) +
    0.03 * Math.cos(u * 26.5 + 1.5);
  return Math.max(0.36, Math.min(0.84, raw));
}

/**
 * Calm layered valley horizon rendered with an 8x8 Bayer ordered-dither matrix.
 * Zero continuous animation loop: redraws only on ResizeObserver, theme change,
 * or pointer hover sharpness changes on fine-pointer devices.
 */
export default function DitherHorizonFooter() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const finePointerQuery = window.matchMedia?.("(hover: hover) and (pointer: fine)");
    const darkSchemeQuery = window.matchMedia?.("(prefers-color-scheme: dark)");

    let pointerU: number | null = null;
    let rafId: number | null = null;
    let widthCss = 0;
    let heightCss = 0;

    const draw = () => {
      rafId = null;
      if (widthCss <= 0 || heightCss <= 0) return;

      const bw = Math.max(1, Math.ceil(widthCss / BUFFER_SCALE));
      const bh = Math.max(1, Math.ceil(heightCss / BUFFER_SCALE));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }

      const image = ctx.createImageData(bw, bh);
      const data = image.data;
      const isDark = readIsDarkTheme();

      // Light mode: transparent -> sage #B3AF8F / warm parchment #EAE6D7 / gold #C79246 edge
      // Dark mode: transparent -> #191612 -> #121315 with dusk crest gold #DFB169 (18%) & verdigris #66999B (14%)
      for (let x = 0; x < bw; x++) {
        const u = bw > 1 ? x / (bw - 1) : 0.5;
        const backY = ridgeBack(u) * bh;
        const frontY = ridgeFront(u) * bh;

        // Subtle local crispness focus when hovering with a fine pointer
        let focus = 0;
        if (pointerU !== null) {
          const dist = Math.abs(u - pointerU);
          focus = clamp01(1 - dist / 0.22);
          focus = focus * focus;
        }

        for (let y = 0; y < bh; y++) {
          const threshold = BAYER_8X8[((y & 7) << 3) | (x & 7)];
          const idx = (y * bw + x) * 4;

          const depthFront = (y - frontY) / Math.max(1, bh - frontY);
          const depthBack = (y - backY) / Math.max(1, frontY - backY);

          let r = 0;
          let g = 0;
          let b = 0;
          let a = 0;

          if (y >= frontY) {
            const t = clamp01(depthFront);
            const crestBand = y - frontY;
            if (isDark) {
              // Dusk gold crest along front ridge fading into #191612 -> #121315
              if (crestBand < 1.25 && threshold < 0.72 + focus * 0.22) {
                r = 223;
                g = 177;
                b = 105;
                a = Math.round(255 * (0.18 + focus * 0.14));
              } else {
                const density = clamp01(0.24 + Math.pow(t, 0.78) * 0.78 + focus * 0.06);
                if (threshold <= density) {
                  r = Math.round(25 + (18 - 25) * t);
                  g = Math.round(22 + (19 - 22) * t);
                  b = Math.round(18 + (21 - 18) * t);
                  a = Math.round(255 * clamp01(0.72 + t * 0.28));
                }
              }
            } else {
              // Light mode: delicate antique gold #C79246 crest over parchment #EAE6D7 & sage #B3AF8F
              if (crestBand < 1.15 && threshold < 0.56 + focus * 0.24) {
                r = 199;
                g = 146;
                b = 70;
                a = Math.round(255 * (0.36 + focus * 0.18));
              } else {
                const density = clamp01(0.28 + Math.pow(t, 0.72) * 0.74 + focus * 0.05);
                if (threshold <= density) {
                  const warmMix = clamp01(t * 0.85);
                  // #EAE6D7 (234, 230, 215) softly settles into #F6F4EC (246, 244, 236) at bottom
                  r = Math.round(234 + (246 - 234) * warmMix);
                  g = Math.round(230 + (244 - 230) * warmMix);
                  b = Math.round(215 + (236 - 215) * warmMix);
                  a = Math.round(255 * clamp01(0.62 + t * 0.34));
                }
              }
            }
          } else if (y >= backY) {
            const t = clamp01(depthBack);
            const crestBand = y - backY;
            if (isDark) {
              // Distant dusk crest with whisper-thin verdigris #66999B (14%)
              if (crestBand < 1.2 && threshold < 0.64 + focus * 0.2) {
                r = 102;
                g = 153;
                b = 155;
                a = Math.round(255 * (0.14 + focus * 0.1));
              } else {
                const density = clamp01(0.14 + t * 0.52 + focus * 0.05);
                if (threshold <= density) {
                  r = 25;
                  g = 22;
                  b = 18;
                  a = Math.round(255 * clamp01(0.42 + t * 0.34));
                }
              }
            } else {
              // Distant sage #B3AF8F valley shoulder with whisper antique gold highlight
              if (crestBand < 1.0 && threshold < 0.38 + focus * 0.2) {
                r = 199;
                g = 146;
                b = 70;
                a = Math.round(255 * (0.24 + focus * 0.12));
              } else {
                const density = clamp01(0.12 + t * 0.44 + focus * 0.05);
                if (threshold <= density) {
                  r = 179;
                  g = 175;
                  b = 143;
                  a = Math.round(255 * clamp01(0.26 + t * 0.28));
                }
              }
            }
          }

          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = a;
        }
      }

      ctx.putImageData(image, 0, 0);
    };

    const scheduleDraw = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(draw);
    };

    const measureAndDraw = () => {
      const rect = wrap.getBoundingClientRect();
      widthCss = Math.round(rect.width);
      heightCss = Math.round(rect.height);
      draw();
    };

    measureAndDraw();

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextW = Math.round(entry.contentRect.width);
      const nextH = Math.round(entry.contentRect.height);
      if (nextW === widthCss && nextH === heightCss) return;
      widthCss = nextW;
      heightCss = nextH;
      scheduleDraw();
    });
    resizeObserver.observe(wrap);

    const mutationObserver = new MutationObserver(() => {
      scheduleDraw();
    });
    mutationObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    });

    const handleSchemeChange = () => scheduleDraw();
    darkSchemeQuery?.addEventListener("change", handleSchemeChange);

    // Optional hover sharpness reaction on parent footer (canvas stays pointer-events: none)
    const host = wrap.parentElement;
    const handlePointerMove = (event: PointerEvent) => {
      if (!finePointerQuery?.matches || reducedMotionQuery?.matches) return;
      const rect = wrap.getBoundingClientRect();
      if (rect.width <= 0) return;
      pointerU = clamp01((event.clientX - rect.left) / rect.width);
      scheduleDraw();
    };
    const handlePointerLeave = () => {
      if (pointerU === null) return;
      pointerU = null;
      scheduleDraw();
    };

    if (host) {
      host.addEventListener("pointermove", handlePointerMove, { passive: true });
      host.addEventListener("pointerleave", handlePointerLeave, { passive: true });
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      darkSchemeQuery?.removeEventListener("change", handleSchemeChange);
      if (host) {
        host.removeEventListener("pointermove", handlePointerMove);
        host.removeEventListener("pointerleave", handlePointerLeave);
      }
    };
  }, []);

  return (
    <div ref={wrapRef} className={styles.horizon} aria-hidden="true">
      <canvas ref={canvasRef} className={styles.canvas} />
    </div>
  );
}
