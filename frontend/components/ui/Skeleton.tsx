import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

type SkeletonVariant = "line" | "pill" | "circle" | "block";
type SkeletonTone = "default" | "celestial";

export interface SkeletonProps {
  variant?: SkeletonVariant;
  tone?: SkeletonTone;
  className?: string;
  style?: CSSProperties;
}

/** GPU-composited shimmer block aligned to Assurely's navy, sky-blue, and cream-gold palette. */
export function Skeleton({
  variant = "block",
  tone = "default",
  className,
  style,
}: SkeletonProps) {
  const radiusClass =
    variant === "circle"
      ? "rounded-full"
      : variant === "pill"
        ? "rounded-full"
        : variant === "line"
          ? "rounded-md"
          : "rounded-2xl";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "assurely-skeleton",
        tone === "celestial" && "assurely-skeleton-celestial",
        radiusClass,
        className
      )}
      style={style}
    />
  );
}

/** Compact header slot shimmer matching UserButton / Sign-in pill dimensions (zero CLS). */
export function AccountPillSkeleton({ label = "Loading account" }: { label?: string }) {
  return (
    <span role="status" aria-live="polite" className="assurely-account-skeleton">
      <span aria-hidden="true" className="assurely-skeleton assurely-account-skeleton-dot" />
      <span aria-hidden="true" className="assurely-skeleton assurely-account-skeleton-bar" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Studio skeleton matching the revamped /workspace celestial hero, bento tabs, and panel. */
export function WorkspaceSkeleton({ label = "Opening your case workspace…" }: { label?: string }) {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto flex w-full max-w-[1160px] flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8"
    >
      <span className="sr-only">{label}</span>

      {/* Celestial hero skeleton */}
      <div className="relative overflow-hidden rounded-[24px] border border-[#78c4ef]/20 bg-gradient-to-br from-[#092f72] via-[#0c316d] to-[#081b3b] px-6 py-7 sm:px-8 sm:py-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex max-w-[560px] flex-1 flex-col gap-3">
            <Skeleton tone="celestial" variant="pill" className="h-3.5 w-40" />
            <Skeleton tone="celestial" variant="line" className="h-9 w-72 max-w-full sm:h-11 sm:w-96" />
            <Skeleton tone="celestial" variant="line" className="h-3.5 w-full max-w-[460px]" />
            <Skeleton tone="celestial" variant="line" className="h-3.5 w-3/4 max-w-[340px]" />
          </div>
          <Skeleton tone="celestial" variant="pill" className="h-10 w-36 shrink-0" />
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Skeleton tone="celestial" variant="pill" className="h-8 w-28" />
            <Skeleton tone="celestial" variant="pill" className="h-8 w-28" />
            <Skeleton tone="celestial" variant="pill" className="h-8 w-32" />
          </div>
          <Skeleton tone="celestial" variant="pill" className="h-4 w-44" />
        </div>
      </div>

      {/* 3-card bento mode switcher skeleton */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="flex items-center gap-3.5 rounded-2xl border border-light bg-static px-4 py-3.5"
          >
            <Skeleton variant="block" className="size-10 shrink-0 rounded-xl" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton variant="line" className="h-3.5 w-28" />
              <Skeleton variant="line" className="h-2.5 w-20" />
            </div>
          </div>
        ))}
      </div>

      {/* Active panel skeleton */}
      <div className="rounded-[24px] border border-light bg-static p-5 sm:p-7">
        <div className="flex items-start gap-4 border-b border-light pb-5">
          <Skeleton variant="block" className="size-12 shrink-0 rounded-2xl" />
          <div className="flex flex-1 flex-col gap-2.5">
            <div className="flex flex-wrap gap-2">
              <Skeleton variant="pill" className="h-5 w-32" />
              <Skeleton variant="pill" className="h-5 w-28" />
            </div>
            <Skeleton variant="line" className="h-7 w-64 max-w-full" />
            <Skeleton variant="line" className="h-3.5 w-full max-w-[520px]" />
          </div>
        </div>

        {/* 4-step path skeleton */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 min-[440px]:grid-cols-2 sm:grid-cols-4">
          {[0, 1, 2, 3].map((step) => (
            <div key={step} className="flex items-center gap-2.5 rounded-2xl border border-light bg-weakest px-3.5 py-2.5">
              <Skeleton variant="circle" className="size-5 shrink-0" />
              <Skeleton variant="line" className="h-3 w-24 flex-1" />
            </div>
          ))}
        </div>

        {/* Inner form card skeleton */}
        <div className="mt-5 flex flex-col gap-4 rounded-2xl border border-light bg-weakest p-5">
          <div className="flex items-center gap-2.5">
            <Skeleton variant="pill" className="h-5 w-16" />
            <Skeleton variant="line" className="h-4 w-52 max-w-full" />
          </div>
          <Skeleton variant="line" className="h-3 w-28" />
          <Skeleton variant="block" className="h-11 w-full rounded-xl" />
          <div className="flex flex-wrap gap-2.5 pt-1">
            <Skeleton variant="pill" className="h-10 w-44" />
            <Skeleton variant="pill" className="h-10 w-36" />
          </div>
        </div>
      </div>
    </section>
  );
}

/** Compact shimmer skeleton matching the Clerk auth card. */
export function AuthPanelSkeleton({ label = "Loading secure account access…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="flex w-full max-w-[420px] flex-col gap-4 py-2">
      <span className="sr-only">{label}</span>
      <Skeleton variant="pill" className="h-3 w-28" />
      <div className="flex flex-col gap-2">
        <Skeleton variant="line" className="h-9 w-56 max-w-full" />
        <Skeleton variant="line" className="h-9 w-48 max-w-full" />
      </div>
      <Skeleton variant="line" className="h-3.5 w-full max-w-[340px]" />
      <Skeleton variant="block" className="mt-2 h-11 w-full rounded-xl" />
      <div className="flex items-center gap-3 py-1">
        <Skeleton variant="line" className="h-px flex-1" />
        <Skeleton variant="pill" className="h-3 w-8" />
        <Skeleton variant="line" className="h-px flex-1" />
      </div>
      <Skeleton variant="block" className="h-11 w-full rounded-xl" />
      <Skeleton variant="pill" className="mt-1 h-11 w-full" />
    </div>
  );
}
