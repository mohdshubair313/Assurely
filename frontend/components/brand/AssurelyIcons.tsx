import type { CSSProperties, ReactNode } from "react";
import styles from "./AssurelyIcons.module.css";

export type AssurelyIconAccent = "none" | "gold" | "sky" | "navy";

export interface AssurelyIconProps {
  /** Pixel width and height. Defaults to 18. */
  size?: number;
  /** Stroke width matching the unified IconsRoom-inspired aesthetic. Defaults to 1.75. */
  strokeWidth?: number;
  /** Optional secondary accent stroke color for duotone highlights. */
  accent?: AssurelyIconAccent;
  /** Enables subtle GPU-composited hover/active motion. Defaults to true. */
  animated?: boolean;
  /** Marks active state for dynamic icons like VoiceWaveIcon or RefreshIcon. */
  active?: boolean;
  className?: string;
  style?: CSSProperties;
  "aria-label"?: string;
  "aria-hidden"?: boolean | "true" | "false";
}

type MotionVariant =
  | "subtle"
  | "nudgeRight"
  | "nudgeLeft"
  | "lift"
  | "spin"
  | "none";

function accentClass(accent: AssurelyIconAccent): string {
  switch (accent) {
    case "gold":
      return styles.accentGold;
    case "sky":
      return styles.accentSky;
    case "navy":
      return styles.accentNavy;
    default:
      return styles.accentCurrent;
  }
}

function motionClass(variant: MotionVariant, animated: boolean): string {
  if (!animated || variant === "none") return "";
  switch (variant) {
    case "nudgeRight":
      return styles.motionNudgeRight;
    case "nudgeLeft":
      return styles.motionNudgeLeft;
    case "lift":
      return styles.motionLift;
    case "spin":
      return styles.motionSpin;
    default:
      return styles.motionSubtle;
  }
}

function IconFrame({
  size = 18,
  strokeWidth = 1.75,
  animated = true,
  motion = "subtle",
  extraClass,
  className,
  style,
  "aria-label": ariaLabel,
  "aria-hidden": ariaHidden,
  children,
}: Omit<AssurelyIconProps, "accent" | "active"> & {
  motion?: MotionVariant;
  extraClass?: string;
  children: ReactNode;
}) {
  const hidden = ariaLabel ? false : (ariaHidden ?? true);
  const cls = [
    styles.icon,
    motionClass(motion, animated),
    extraClass ?? "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cls}
      style={style}
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      aria-hidden={hidden}
    >
      {children}
    </svg>
  );
}

export function ShieldCheckIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M12 3.2 5 5.9v5.4c0 4.6 3 7.8 7 9.5 4-1.7 7-4.9 7-9.5V5.9L12 3.2Z" />
      <path d="m9 12.2 2.1 2.1 4.2-4.6" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function FileClauseIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M6.5 3.5h7.4L18.5 8v12.5h-12v-17Z" />
      <path d="M13.5 3.5V8.5h5" />
      <path d="M9.5 12.5h5.5M9.5 16h3.8" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function UploadIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame motion="lift" {...props}>
      <path d="M4.5 15.5v2.75A2.25 2.25 0 0 0 6.75 20.5h10.5a2.25 2.25 0 0 0 2.25-2.25V15.5" />
      <path d="M12 14.75V4.25m0 0-4 4m4-4 4 4" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function SearchLensIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="10.75" cy="10.75" r="6.5" />
      <path d="m15.6 15.6 4.4 4.4" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function ChatIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M4.2 5.5a1.8 1.8 0 0 1 1.8-1.8h12a1.8 1.8 0 0 1 1.8 1.8v9a1.8 1.8 0 0 1-1.8 1.8H9.5l-4 3.4c-.5.4-1.3.05-1.3-.6V5.5Z" />
      <path d="M8.5 9h7M8.5 12.2h4.2" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function CompareIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M4.5 7.5h15M4.5 16.5h15" />
      <path d="m8 4.2-3.5 3.3L8 10.8" className={accentClass(accent)} />
      <path d="m16 13.2 3.5 3.3-3.5 3.3" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function ScaleIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M12 4v15.5M7.5 19.5h9" />
      <path d="M5 7.5h14" className={accentClass(accent)} />
      <path d="m5 7.5-2.3 5.2a2.6 2.6 0 0 0 4.6 0L5 7.5Zm14 0-2.3 5.2a2.6 2.6 0 0 0 4.6 0L19 7.5Z" />
    </IconFrame>
  );
}

export function FolderIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M3.5 7.2a1.7 1.7 0 0 1 1.7-1.7h4.2l1.8 2.2h7.6a1.7 1.7 0 0 1 1.7 1.7v8.4a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7V7.2Z" />
      <path d="M3.5 10.4h17" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function LockIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <rect x="5" y="10.2" width="14" height="9.8" rx="2.2" />
      <path d="M8.3 10.2V7.6a3.7 3.7 0 0 1 7.4 0v2.6" />
      <path d="M12 14v2.4" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function CheckIcon({ accent = "none", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="m5 12.6 4.4 4.4L19.2 7" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function AlertIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M10.4 4.3 3.4 16.9A1.8 1.8 0 0 0 5 19.6h14a1.8 1.8 0 0 0 1.6-2.7L13.6 4.3a1.8 1.8 0 0 0-3.2 0Z" />
      <path d="M12 9.4v4m0 3.1h.01" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function InfoIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11.2v4.3M12 8.1h.01" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function ClockIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v4.8l3.2 1.9" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function MicIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <rect x="9" y="3.5" width="6" height="10.2" rx="3" />
      <path d="M5.8 11.2a6.2 6.2 0 0 0 12.4 0M12 17.4v3.1M8.8 20.5h6.4" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function MicOffIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M9 9v1.7a3 3 0 0 0 5.1 2.1M15 9.2V6.5a3 3 0 0 0-5.4-1.8" />
      <path d="M5.8 11.2a6.2 6.2 0 0 0 9.6 5.2M18.2 11.2a6.2 6.2 0 0 1-.8 3M12 17.4v3.1M8.8 20.5h6.4" />
      <path d="m4 4 16 16" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function VoiceWaveIcon({
  accent = "sky",
  active = false,
  ...props
}: AssurelyIconProps) {
  return (
    <IconFrame
      {...props}
      extraClass={active ? styles.waveActive : undefined}
    >
      <path d="M4.5 10.2v3.6" className={`${styles.waveBar} ${styles.waveBar1}`} />
      <path
        d="M9.5 6.5v11"
        className={`${styles.waveBar} ${styles.waveBar2} ${accentClass(accent)}`}
      />
      <path d="M14.5 8.4v7.2" className={`${styles.waveBar} ${styles.waveBar3}`} />
      <path
        d="M19.5 5v14"
        className={`${styles.waveBar} ${styles.waveBar4} ${accentClass(accent)}`}
      />
    </IconFrame>
  );
}

export function VolumeIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M4.5 9.5H8l4.5-3.8v12.6L8 14.5H4.5v-5Z" />
      <path d="M15.8 9a4.2 4.2 0 0 1 0 6M18.4 6.5a7.8 7.8 0 0 1 0 11" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function PhoneOffIcon({ accent = "none", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M3.8 14.2c4.4-4.2 12-4.2 16.4 0 .6.5.6 1.4.1 2l-1.8 1.8c-.5.5-1.3.5-1.8.1l-2.1-1.7a1.3 1.3 0 0 1-.4-1.3l.3-1.4a10.4 10.4 0 0 0-5 0l.3 1.4c.1.5 0 1-.4 1.3l-2.1 1.7c-.5.4-1.3.4-1.8-.1l-1.8-1.8a1.4 1.4 0 0 1 .1-2Z" />
      <path d="m4.5 4.5 15 15" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function AdvisorIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M5.2 19.6a6.8 6.8 0 0 1 13.6 0" />
      <path d="M17.8 5.2v2.4M16.6 6.4H19" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function SparkBeaconIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame motion="spin" {...props}>
      <path
        d="M12 3.2 13.9 9.1 19.8 11 13.9 12.9 12 18.8 10.1 12.9 4.2 11 10.1 9.1 12 3.2Z"
        className={accentClass(accent)}
      />
      <path d="M18.6 16.8v2.6M17.3 18.1h2.6" />
    </IconFrame>
  );
}

export function ArrowRightIcon({ accent = "none", ...props }: AssurelyIconProps) {
  return (
    <IconFrame motion="nudgeRight" {...props}>
      <path d="M4.5 12h14.5m0 0-5.4-5.4m5.4 5.4-5.4 5.4" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function ArrowLeftIcon({ accent = "none", ...props }: AssurelyIconProps) {
  return (
    <IconFrame motion="nudgeLeft" {...props}>
      <path d="M19.5 12H5m0 0 5.4-5.4M5 12l5.4 5.4" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function ExternalLinkIcon({ accent = "none", ...props }: AssurelyIconProps) {
  return (
    <IconFrame motion="lift" {...props}>
      <path d="M14.2 4.5h5.3v5.3M19.5 4.5l-8.8 8.8" className={accentClass(accent)} />
      <path d="M18.5 13.5v4.3a1.7 1.7 0 0 1-1.7 1.7H6.2a1.7 1.7 0 0 1-1.7-1.7V7.2a1.7 1.7 0 0 1 1.7-1.7h4.3" />
    </IconFrame>
  );
}

export function ChevronDownIcon({ accent = "none", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="m6.2 9.4 5.8 5.8 5.8-5.8" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function MenuIcon({ accent = "none", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M4.5 7.5h15M4.5 12h15M4.5 16.5h10" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function CloseIcon({ accent = "none", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="m6.2 6.2 11.6 11.6M17.8 6.2 6.2 17.8" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function SunIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame motion="spin" {...props}>
      <circle cx="12" cy="12" r="4.1" className={accentClass(accent)} />
      <path d="M12 3.2v2.1M12 18.7v2.1M3.2 12h2.1M18.7 12h2.1M5.8 5.8l1.5 1.5M16.7 16.7l1.5 1.5M18.2 5.8l-1.5 1.5M7.3 16.7l-1.5 1.5" />
    </IconFrame>
  );
}

export function MoonIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M19.2 14.3A7.7 7.7 0 0 1 9.7 4.8a7.8 7.8 0 1 0 9.5 9.5Z" />
      <path d="M16.4 4.2v2.4M15.2 5.4h2.4" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function HeartPulseIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M12 19.6 4.7 12.6a4.7 4.7 0 0 1 6.7-6.6l.6.6.6-.6a4.7 4.7 0 0 1 6.7 6.6L12 19.6Z" />
      <path d="M7.6 11.8h2l1.2-2.2 1.8 4 1.3-1.8h2.5" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function EyeIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M2.8 12s3.5-6 9.2-6 9.2 6 9.2 6-3.5 6-9.2 6-9.2-6-9.2-6Z" />
      <circle cx="12" cy="12" r="2.6" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function RefreshIcon({
  accent = "none",
  active = false,
  ...props
}: AssurelyIconProps) {
  return (
    <IconFrame
      motion="spin"
      extraClass={active ? styles.spinActive : undefined}
      {...props}
    >
      <path d="M19.2 11.5a7.2 7.2 0 1 1-2.1-5.1L19.4 8.5" className={accentClass(accent)} />
      <path d="M19.4 4.2v4.3h-4.3" />
    </IconFrame>
  );
}

export function TrashIcon({ accent = "none", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M5 7h14M9.4 7V4.8h5.2V7M7.2 7l.9 12.1a1.5 1.5 0 0 0 1.5 1.4h4.8a1.5 1.5 0 0 0 1.5-1.4L16.8 7" />
      <path d="M10.4 11.2v5M13.6 11.2v5" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function BookOpenIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="M12 6.5c-2.1-1.6-4.8-2.1-8-1.6v13.2c3.2-.5 5.9 0 8 1.6 2.1-1.6 4.8-2.1 8-1.6V4.9c-3.2-.5-5.9 0-8 1.6Z" />
      <path d="M12 6.5v13.2" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function ClipboardCheckIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <rect x="8.2" y="3.2" width="7.6" height="3.2" rx="1.2" />
      <path d="M8.2 5H6.6a1.8 1.8 0 0 0-1.8 1.8v11.6a1.8 1.8 0 0 0 1.8 1.8h10.8a1.8 1.8 0 0 0 1.8-1.8V6.8A1.8 1.8 0 0 0 17.4 5h-1.6" />
      <path d="m8.9 13 2.1 2.1 4.2-4.3" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function CompassIcon({ accent = "gold", ...props }: AssurelyIconProps) {
  return (
    <IconFrame motion="spin" {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m15.6 8.4-2.2 5.2-5 2 2.2-5.2 5-2Z" className={accentClass(accent)} />
    </IconFrame>
  );
}

export function LayersIcon({ accent = "sky", ...props }: AssurelyIconProps) {
  return (
    <IconFrame {...props}>
      <path d="m12 4 8.2 4.3L12 12.6 3.8 8.3 12 4Z" />
      <path d="m3.8 12.3 8.2 4.3 8.2-4.3" className={accentClass(accent)} />
      <path d="m3.8 16.2 8.2 4.3 8.2-4.3" />
    </IconFrame>
  );
}

export function GithubIcon({ size = 18, className, style, animated = true, "aria-label": ariaLabel, "aria-hidden": ariaHidden }: AssurelyIconProps) {
  const hidden = ariaLabel ? false : (ariaHidden ?? true);
  const cls = [styles.icon, animated ? styles.motionSubtle : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={cls}
      style={style}
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      aria-hidden={hidden}
    >
      <path d="M12 2.2a9.8 9.8 0 0 0-3.1 19.1c.5.1.68-.22.68-.48v-1.7c-2.73.6-3.3-1.32-3.3-1.32-.45-1.13-1.1-1.43-1.1-1.43-.9-.61.07-.6.07-.6 1 .07 1.52 1.02 1.52 1.02.88 1.52 2.32 1.08 2.88.83.1-.64.35-1.08.63-1.33-2.18-.25-4.47-1.09-4.47-4.85 0-1.07.38-1.95 1.01-2.63-.1-.25-.44-1.25.1-2.6 0 0 .82-.26 2.7 1a9.4 9.4 0 0 1 4.9 0c1.87-1.26 2.69-1 2.69-1 .54 1.35.2 2.35.1 2.6.63.68 1.01 1.56 1.01 2.63 0 3.77-2.3 4.6-4.48 4.84.35.3.67.91.67 1.84v2.73c0 .27.18.59.69.48A9.8 9.8 0 0 0 12 2.2Z" />
    </svg>
  );
}

export const assurelyIconMap = {
  shield: ShieldCheckIcon,
  file: FileClauseIcon,
  upload: UploadIcon,
  search: SearchLensIcon,
  chat: ChatIcon,
  compare: CompareIcon,
  scale: ScaleIcon,
  folder: FolderIcon,
  lock: LockIcon,
  check: CheckIcon,
  alert: AlertIcon,
  info: InfoIcon,
  clock: ClockIcon,
  mic: MicIcon,
  micOff: MicOffIcon,
  voice: VoiceWaveIcon,
  volume: VolumeIcon,
  phoneOff: PhoneOffIcon,
  advisor: AdvisorIcon,
  spark: SparkBeaconIcon,
  arrowRight: ArrowRightIcon,
  arrowLeft: ArrowLeftIcon,
  external: ExternalLinkIcon,
  chevronDown: ChevronDownIcon,
  menu: MenuIcon,
  close: CloseIcon,
  sun: SunIcon,
  moon: MoonIcon,
  heart: HeartPulseIcon,
  eye: EyeIcon,
  refresh: RefreshIcon,
  trash: TrashIcon,
  book: BookOpenIcon,
  clipboard: ClipboardCheckIcon,
  compass: CompassIcon,
  layers: LayersIcon,
  github: GithubIcon,
} as const;

export type AssurelyIconName = keyof typeof assurelyIconMap;

export function AssurelyIcon({
  name,
  ...props
}: AssurelyIconProps & { name: AssurelyIconName }) {
  const Component = assurelyIconMap[name];
  return <Component {...props} />;
}
