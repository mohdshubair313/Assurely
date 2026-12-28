"use client";

import { useId } from "react";
import styles from "./AssurelyMark.module.css";

export type AssurelyMarkVariant = "default" | "mono" | "light";

export interface AssurelyMarkProps {
  /** Pixel width and height of the square mark. Defaults to 32. */
  size?: number;
  /** Enables subtle ambient & hover motion (respects prefers-reduced-motion). */
  animated?: boolean;
  /** Color variant: "default" (navy/sky/gold), "light" (for dark/celestial backgrounds), or "mono" (currentColor). */
  variant?: AssurelyMarkVariant;
  /** Additional className passed to the SVG element. */
  className?: string;
  /** Accessible label. Omit when decorative next to visible "Assurely" text. */
  title?: string;
}

/**
 * Assurely's geometric brand mark: an observatory shield-aperture holding a
 * refracting sky-blue lens and a warm golden evidence beacon.
 */
export function AssurelyMark({
  size = 32,
  animated = true,
  variant = "default",
  className,
  title,
}: AssurelyMarkProps) {
  const uid = useId().replace(/:/g, "");
  const shieldGradId = `am-shield-${uid}`;
  const lensGradId = `am-lens-${uid}`;
  const goldGradId = `am-gold-${uid}`;

  const isMono = variant === "mono";
  const isLight = variant === "light";

  const frameStroke = isMono
    ? "currentColor"
    : isLight
      ? "#FFF0CF"
      : "#0B3880";
  const orbitStroke = isMono
    ? "currentColor"
    : isLight
      ? "#7EC8F0"
      : "#5BA9D8";
  const lensFill = isMono
    ? "none"
    : `url(#${lensGradId})`;
  const beaconFill = isMono
    ? "currentColor"
    : `url(#${goldGradId})`;
  const innerStroke = isMono
    ? "currentColor"
    : isLight
      ? "#092F72"
      : "#FFFFFF";
  const shieldFill = isMono
    ? "none"
    : isLight
      ? "rgba(9, 47, 114, 0.55)"
      : `url(#${shieldGradId})`;
  const pillarStroke = isMono
    ? "currentColor"
    : isLight
      ? "#FFF0CF"
      : "#E7C47E";

  const combinedClass = [
    styles.mark,
    animated ? styles.markAnimated : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={combinedClass}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}

      {!isMono && (
        <defs>
          <linearGradient
            id={shieldGradId}
            x1="8"
            y1="5"
            x2="39"
            y2="43"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#0F4698" />
            <stop offset="55%" stopColor="#092F72" />
            <stop offset="100%" stopColor="#16232E" />
          </linearGradient>

          <linearGradient
            id={lensGradId}
            x1="15"
            y1="14"
            x2="33"
            y2="34"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor={isLight ? "#A7DDF8" : "#7EC8F0"} />
            <stop offset="55%" stopColor="#5BA9D8" />
            <stop offset="100%" stopColor="#187CB8" />
          </linearGradient>

          <linearGradient
            id={goldGradId}
            x1="28"
            y1="8"
            x2="38"
            y2="18"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FFF0CF" />
            <stop offset="55%" stopColor="#E7C47E" />
            <stop offset="100%" stopColor="#C98D32" />
          </linearGradient>
        </defs>
      )}

      {/* Subtle observatory orbital track */}
      <g className={styles.scanRing}>
        <circle
          cx="24"
          cy="24"
          r="21.5"
          stroke={orbitStroke}
          strokeOpacity={isMono ? 0.35 : isLight ? 0.34 : 0.32}
          strokeWidth="1.25"
          strokeDasharray="4 6"
          strokeLinecap="round"
        />
      </g>

      {/* Architectural shield-aperture silhouette */}
      <path
        d="M24 5.5L8.75 11.15C7.98 11.43 7.5 12.16 7.5 12.98V23.4C7.5 32.3 14.08 38.68 23.22 42.22C23.72 42.41 24.28 42.41 24.78 42.22C33.92 38.68 40.5 32.3 40.5 23.4V12.98C40.5 12.16 40.02 11.43 39.25 11.15L24 5.5Z"
        fill={shieldFill}
        stroke={frameStroke}
        strokeWidth={isMono ? 2 : 1.75}
        strokeLinejoin="round"
      />

      {/* Refracting sky-blue arc inside the shield */}
      <g className={styles.orbitArc}>
        <path
          d="M15.4 20.5C17.05 15.65 21.8 13.05 26.8 14.15C31.35 15.15 34.45 19.2 34.15 23.85C33.85 28.5 30.25 32.2 25.65 32.75"
          stroke={orbitStroke}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </g>

      {/* Central clarity prism / aperture lens */}
      <g className={styles.prismLens}>
        <circle
          cx="23.5"
          cy="23.5"
          r="6.25"
          fill={lensFill}
          fillOpacity={isMono ? 0 : isLight ? 0.92 : 0.95}
          stroke={isMono ? "currentColor" : isLight ? "#FFF0CF" : "#EAF4FB"}
          strokeWidth="1.4"
        />
        {/* Clean crisp horizon verification line through lens */}
        <path
          d="M20.4 23.8L22.65 26.05L27 21.1"
          stroke={innerStroke}
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Golden meridian axis notch anchoring bottom evidence point */}
      <path
        d="M24 34.5V37.6"
        stroke={pillarStroke}
        strokeWidth="1.75"
        strokeLinecap="round"
      />

      {/* Warm golden 4-point observatory beacon */}
      <g className={styles.beacon}>
        <path
          d="M33 8.2L34.05 11.95L37.8 13L34.05 14.05L33 17.8L31.95 14.05L28.2 13L31.95 11.95L33 8.2Z"
          fill={beaconFill}
          stroke={isMono ? "none" : isLight ? "#092F72" : "#0B3880"}
          strokeWidth="0.45"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

export default AssurelyMark;
