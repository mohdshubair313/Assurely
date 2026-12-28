"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useWorkspaceAccount } from "@/components/auth/AccountBoundary";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  FileClauseIcon,
  RefreshIcon,
  ShieldCheckIcon,
  VoiceWaveIcon,
} from "@/components/brand/AssurelyIcons";
import AssurelyMark from "@/components/brand/AssurelyMark";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription, InlineAlertIcon } from "@/components/createui/inline-alert";
import { Input } from "@/components/createui/input";
import { StatusBadge } from "@/components/createui/status-badge";
import {
  ApiError,
  reportStatus,
  releaseReport,
  type HumanReviewRequest,
  type Report,
  type ReportStatus,
} from "@/lib/api-client";
import { UUID } from "@/lib/api-contracts";
import {
  CASE_CHANGE_EVENT,
  announceWorkspaceCaseChange,
  formatCaseReference,
  normalizeCaseId,
  parseWorkspaceCaseInput,
  readStoredWorkspaceCaseId,
} from "@/lib/workspace-case";
import { useCaseTask } from "@/hooks/use-case-task";
import { Skeleton } from "@/components/ui/Skeleton";
import EvidenceSources from "./EvidenceSources";
import HumanReviewPanel from "./HumanReviewPanel";
import styles from "@/app/(product)/workspace/workspace.module.css";

function formatTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(parsed)) + " IST";
  } catch {
    return iso;
  }
}

interface LoadedCaseView {
  account: string | null;
  session: string;
  status: ReportStatus;
  report: Report | null;
}

function CaseReportViewInner({
  mode,
  userId,
}: {
  mode: "comparison" | "handoff";
  userId: string | null;
}) {
  const [session, setSessionState] = useState("");
  const sessionRef = useRef("");
  const [lookupDraft, setLookupDraft] = useState("");
  const [lookupError, setLookupError] = useState("");
  const lookupDetailsRef = useRef<HTMLDetailsElement>(null);

  const [view, setView] = useState<LoadedCaseView | null>(null);
  const [autoState, setAutoState] = useState<{
    session: string;
    loading: boolean;
    emptyCase: boolean;
    error: string;
  } | null>(null);
  const [humanReview, setHumanReview] = useState<HumanReviewRequest | null>(null);
  const [humanReviewState, setHumanReviewState] = useState<"loading" | "ready" | "error">("loading");

  const current = view?.session === session && view.account === userId ? view : null;
  const scopedAuto = autoState?.session === session ? autoState : null;
  const autoLoading = Boolean(scopedAuto?.loading);
  const emptyCase = Boolean(scopedAuto?.emptyCase);
  const autoError = scopedAuto?.error ?? "";
  const { run, busy, notice, notify, pendingAction } = useCaseTask(`${userId ?? ""}:${session}`);
  const keys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    function resolveFromLocation() {
      const hashId = normalizeCaseId(window.location.hash.slice(1));
      const resolved = hashId || readStoredWorkspaceCaseId();
      if (hashId) {
        announceWorkspaceCaseChange(hashId);
      }
      if (resolved !== sessionRef.current) {
        sessionRef.current = resolved;
        setSessionState(resolved);
        setView(null);
        setAutoState(null);
        setHumanReview(null);
        setHumanReviewState("loading");
      }
    }

    function handleCaseChange(event: Event) {
      const detail = (event as CustomEvent<{ sessionId?: unknown }>).detail;
      if (detail && typeof detail.sessionId === "string") {
        const nextId = normalizeCaseId(detail.sessionId);
        if (nextId !== sessionRef.current) {
          sessionRef.current = nextId;
          setSessionState(nextId);
          setView(null);
          setAutoState(null);
          setHumanReview(null);
          setHumanReviewState("loading");
        }
      }
    }

    queueMicrotask(() => {
      if (active) resolveFromLocation();
    });
    window.addEventListener("hashchange", resolveFromLocation);
    window.addEventListener("popstate", resolveFromLocation);
    window.addEventListener(CASE_CHANGE_EVENT, handleCaseChange);
    return () => {
      active = false;
      window.removeEventListener("hashchange", resolveFromLocation);
      window.removeEventListener("popstate", resolveFromLocation);
      window.removeEventListener(CASE_CHANGE_EVENT, handleCaseChange);
    };
  }, []);

  useEffect(() => {
    if (!UUID.test(session)) {
      return;
    }

    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setAutoState({ session, loading: true, emptyCase: false, error: "" });
      }
    });

    reportStatus(session, { signal: controller.signal })
      .then((status) => {
        if (controller.signal.aborted) return;
        setView({ account: userId, session, status, report: null });
        setAutoState({ session, loading: false, emptyCase: false, error: "" });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) {
          setView(null);
          setAutoState({ session, loading: false, emptyCase: true, error: "" });
          return;
        }
        setAutoState({
          session,
          loading: false,
          emptyCase: false,
          error:
            error instanceof Error
              ? error.message
              : "The request could not be confirmed. Refresh the case status before retrying.",
        });
      });

    return () => controller.abort();
  }, [session, userId]);

  function selectCase(nextId: string) {
    const normalized = normalizeCaseId(nextId);
    sessionRef.current = normalized;
    setSessionState(normalized);
    setView(null);
    setAutoState(null);
    setHumanReview(null);
    setHumanReviewState("loading");
    announceWorkspaceCaseChange(normalized);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.hash = normalized;
      window.history.replaceState(null, "", url);
    }
  }

  async function refreshStatusManually() {
    if (!UUID.test(session)) return;
    await run(async ({ signal, commit }) => {
      setAutoState({ session, loading: false, emptyCase: false, error: "" });
      try {
        const status = await reportStatus(session, { signal });
        commit(() => {
          setView((previous) => ({
            account: userId,
            session,
            status,
            report:
              previous?.session === session && previous.account === userId
                ? previous.report
                : null,
          }));
          setAutoState({ session, loading: false, emptyCase: false, error: "" });
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          commit(() => {
            setView(null);
            setAutoState({ session, loading: false, emptyCase: true, error: "" });
          });
          return;
        }
        throw error;
      }
    }, "check-status");
  }

  const hasValidCase = UUID.test(session);
  const workspaceHref = hasValidCase ? `/workspace#${session}` : "/workspace";
  const comparisonHref = hasValidCase ? `/comparison#${session}` : "/comparison";
  const handoffHref = hasValidCase ? `/handoff#${session}` : "/handoff";

  const handoffSummary = (() => {
    if (current?.report) {
      return {
        badgeVariant: "success" as const,
        badgeLabel: "Released after verification",
        statusText: "Your reviewed report has passed fresh verification and is open below.",
        nextActor: "You",
        nextAction: "Read each cited statement and its verification date below, or return to Workspace for another question.",
        lastConfirmedUpdate: "Fresh verification passed in this session.",
      };
    }
    if (current?.status.status === "running") {
      return {
        badgeVariant: "info" as const,
        badgeLabel: "Turn in progress",
        statusText: "This case turn is currently marked as running.",
        nextActor: "System check",
        nextAction: "Wait for the turn to settle and refresh status. If it was interrupted, continue in Workspace to close the interrupted turn.",
        lastConfirmedUpdate: `Active turn ${current.status.turn_id.slice(0, 8).toUpperCase()} recorded.`,
      };
    }
    if (current?.status.status === "failed") {
      return {
        badgeVariant: "danger" as const,
        badgeLabel: "Turn incomplete",
        statusText: "The latest turn did not complete and no report was prepared.",
        nextActor: "You",
        nextAction: "Return to Workspace to re-send your question or start a fresh case.",
        lastConfirmedUpdate: `Turn ${current.status.turn_id.slice(0, 8).toUpperCase()} ended without a report.`,
      };
    }
    if (current?.status.report_digest) {
      if (humanReviewState === "loading") {
        return {
          badgeVariant: "info" as const,
          badgeLabel: "Checking review request",
          statusText: "A report is prepared. Checking whether a saved human review request is recorded for this case.",
          nextActor: "System check",
          nextAction: "Wait a moment for the review request status check to finish.",
          lastConfirmedUpdate: `Prepared turn ${current.status.turn_id.slice(0, 8).toUpperCase()}; checking review receipt.`,
        };
      }
      if (humanReviewState === "error") {
        return {
          badgeVariant: "warning" as const,
          badgeLabel: "Review status unavailable",
          statusText: "A report is prepared and remains held, but the saved human review request could not be confirmed right now.",
          nextActor: "You",
          nextAction: "Use Refresh review request below to recheck before submitting another request.",
          lastConfirmedUpdate: `Prepared turn ${current.status.turn_id.slice(0, 8).toUpperCase()}; review receipt unconfirmed.`,
        };
      }
      if (humanReview?.status === "decision_recorded") {
        return {
          badgeVariant: "warning" as const,
          badgeLabel: "Decision recorded · verification required",
          statusText: "A human review decision was recorded. Fresh transaction-time verification is still required before the report can open.",
          nextActor: "You",
          nextAction: "Select Check and open reviewed report to run fresh verification.",
          lastConfirmedUpdate: `Review request saved at ${formatTimestamp(humanReview.requested_at)}.`,
        };
      }
      if (humanReview && ["pending", "assigned", "in_review"].includes(humanReview.status)) {
        return {
          badgeVariant: "warning" as const,
          badgeLabel: "Held for independent review",
          statusText: "Your report is prepared and held. Notification or advisor contact is not confirmed.",
          nextActor: "Independent advisor",
          nextAction: "An authorized independent advisor must inspect and approve this report before delivery.",
          lastConfirmedUpdate: `Review request saved at ${formatTimestamp(humanReview.requested_at)}.`,
        };
      }
      return {
        badgeVariant: "warning" as const,
        badgeLabel: "Held · approval required",
        statusText: "A report has been prepared and remains held. Fresh verification and independent approval are required before release.",
        nextActor: "Independent advisor & you",
        nextAction: "Save a human review request below if needed, or check again once an advisor records an approval decision.",
        lastConfirmedUpdate: `Prepared turn ${current.status.turn_id.slice(0, 8).toUpperCase()}; no release decision confirmed yet.`,
      };
    }
    if (current) {
      return {
        badgeVariant: "neutral" as const,
        badgeLabel: "No report prepared",
        statusText: "This turn completed without a releasable comparison report.",
        nextActor: "You",
        nextAction: "Return to Workspace to add policy details or ask a comparison question.",
        lastConfirmedUpdate: `Turn ${current.status.turn_id.slice(0, 8).toUpperCase()} checked.`,
      };
    }
    return {
      badgeVariant: "info" as const,
      badgeLabel: "No turn recorded yet",
      statusText: "No turn recorded for this case yet.",
      nextActor: "You",
      nextAction: "Send a question in Workspace or complete Guided intake to create the first turn.",
      lastConfirmedUpdate: "No confirmed update recorded yet.",
    };
  })();

  const lookupForm = (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = parseWorkspaceCaseInput(lookupDraft);
        if (!parsed.valid) {
          setLookupError(parsed.error);
          return;
        }
        setLookupError("");
        selectCase(parsed.sessionId);
        setLookupDraft("");
        if (lookupDetailsRef.current) {
          lookupDetailsRef.current.open = false;
        }
      }}
    >
      <FieldGroup>
        <Field size="md" invalid={Boolean(lookupError)}>
          <FieldLabel htmlFor="report-case">Case identifier</FieldLabel>
          <Input
            id="report-case"
            maxLength={140}
            disabled={busy || autoLoading}
            aria-invalid={Boolean(lookupError) || undefined}
            placeholder="Paste your 36-character case ID or workspace link"
            value={lookupDraft}
            onChange={(event) => {
              setLookupDraft(event.target.value);
              if (lookupError) setLookupError("");
            }}
          />
          {lookupError ? (
            <FieldError>{lookupError}</FieldError>
          ) : (
            <FieldDescription>
              Use the same signed-in account that owns the case.{" "}
              <Link href="/sign-in" className="text-primary-base underline">
                Account access
              </Link>
            </FieldDescription>
          )}
        </Field>

        <div>
          <Button
            type="submit"
            variant="primary"
            appearance="solid"
            size="md"
            className="min-h-11"
            disabled={busy || autoLoading}
          >
            <RefreshIcon size={15} />
            <ButtonLabel>Open case status</ButtonLabel>
          </Button>
        </div>
      </FieldGroup>
    </form>
  );

  return (
    <section className={styles.page}>
      <div className={`${styles.heroBand} ${styles.staggerIn}`}>
        <div className={styles.heroBackdrop} aria-hidden="true" />
        <header className={styles.header}>
          <div className={styles.heroIntro}>
            <div className={styles.eyebrow}>
              <AssurelyMark size={18} variant="light" animated />
              <span className={styles.eyebrowRule} aria-hidden="true" />
              <span>
                {mode === "comparison" ? "Your needs, side by side" : "Case review status"}
              </span>
            </div>
            <h1>{mode === "comparison" ? "Your policy report" : "Your review status"}</h1>
            <p>
              {mode === "comparison"
                ? "Open only the reviewed report for your case. Each statement keeps its sources and verification dates."
                : "Check the current turn, who acts next, and the last confirmed update. A prepared report does not confirm advisor contact or delivery."}
            </p>
          </div>

          <Link
            href={workspaceHref}
            className={`${styles.heroGhostBtn} shrink-0`}
          >
            <ArrowLeftIcon size={15} />
            <span>Your workspace</span>
          </Link>
        </header>
      </div>

      <div className={`${styles.panel} ${styles.staggerIn} ${styles.staggerDelay1}`}>
        {hasValidCase ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2>Attached case</h2>
                  <span className={styles.sourceChip}>
                    {formatCaseReference(session)}
                  </span>
                </div>
                <p className="mt-1 text-body-xs text-placeholder">
                  Checking case state for the same signed-in account.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="primary"
                  appearance="outline"
                  size="md"
                  className="min-h-11 dark:border-[#b3af8f]/35 dark:text-[#f2efe6] dark:disabled:border-[#b3af8f]/24 dark:disabled:text-[#b7b5aa]"
                  disabled={busy || autoLoading}
                  loading={pendingAction === "check-status" || autoLoading}
                  onClick={() => void refreshStatusManually()}
                >
                  <RefreshIcon size={15} />
                  <ButtonLabel>Check current status</ButtonLabel>
                </Button>
                <Button asChild variant="neutral-light" appearance="soft" size="md" className="min-h-11">
                  <Link href={mode === "comparison" ? handoffHref : comparisonHref}>
                    <ButtonLabel>
                      {mode === "comparison" ? "Review status" : "Open report view"}
                    </ButtonLabel>
                  </Link>
                </Button>
              </div>
            </div>

            <details
              ref={lookupDetailsRef}
              className="rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface-alt)]/55 p-3.5"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector("summary")?.focus();
                }
              }}
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-body-xs font-semibold text-strongest">
                <span>Look up another case ID</span>
                <ChevronDownIcon size={15} aria-hidden="true" />
              </summary>
              <div className="mt-3 border-t border-[var(--ws-line)] pt-3">
                {lookupForm}
              </div>
            </details>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>Find your case</h2>
            </div>
            <InlineAlert variant="neutral" appearance="soft">
              <InlineAlertContent>
                <InlineAlertDescription className="line-clamp-none">
                  No case is selected yet. Open your{" "}
                  <Link href="/workspace" className="text-primary-base underline">
                    workspace
                  </Link>{" "}
                  or{" "}
                  <Link href="/intake" className="text-primary-base underline">
                    guided intake
                  </Link>{" "}
                  to start one, or paste an existing case ID below.
                </InlineAlertDescription>
              </InlineAlertContent>
            </InlineAlert>
            {lookupForm}
          </div>
        )}
      </div>

      {hasValidCase && autoLoading && !current && (
        <div className={styles.panel} role="status" aria-busy="true" aria-label="Loading case status">
          <div className="flex flex-col gap-3">
            <Skeleton variant="line" className="h-5 w-48" />
            <Skeleton variant="line" className="h-4 w-full max-w-md" />
            <div className="grid gap-3 md:grid-cols-3">
              <Skeleton variant="block" className="h-20 w-full rounded-xl" />
              <Skeleton variant="block" className="h-20 w-full rounded-xl" />
              <Skeleton variant="block" className="h-20 w-full rounded-xl" />
            </div>
          </div>
          <span className="sr-only">Checking the latest status for this case…</span>
        </div>
      )}

      {mode === "comparison" && hasValidCase && emptyCase && !current && (
        <div className={styles.panel}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2>No report recorded yet</h2>
            <Badge variant="info" appearance="soft" size="sm" shape="pill">
              No turn yet
            </Badge>
          </div>
          <p className="text-body-sm text-body">
            No turn recorded for this case yet. Send a question in your workspace or complete guided intake to generate a sourced report check.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild variant="primary" appearance="solid" size="md" className="min-h-11">
              <Link href={workspaceHref}>
                <ButtonLabel>Open workspace</ButtonLabel>
                <ArrowRightIcon size={15} />
              </Link>
            </Button>
            <Button asChild variant="neutral-light" appearance="outline" size="md" className="min-h-11">
              <Link href="/intake">
                <ButtonLabel>Start guided intake</ButtonLabel>
              </Link>
            </Button>
          </div>
        </div>
      )}

      {autoError && (
        <div className="mb-5">
          <InlineAlert variant="danger" appearance="soft" role="alert">
            <InlineAlertContent>
              <InlineAlertDescription className="line-clamp-none">
                {autoError}
              </InlineAlertDescription>
            </InlineAlertContent>
          </InlineAlert>
        </div>
      )}

      {mode === "handoff" && hasValidCase && (current || emptyCase) && (
        <div className={styles.panel}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2>Review status overview</h2>
            <Badge
              variant={handoffSummary.badgeVariant}
              appearance="soft"
              size="md"
              shape="pill"
            >
              {handoffSummary.badgeLabel}
            </Badge>
          </div>

          <dl className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface-alt)]/55 p-4">
              <dt className="text-ui-caption-xs uppercase text-placeholder">
                Current status
              </dt>
              <dd className="mt-1.5 text-body-sm text-strongest">
                {handoffSummary.statusText}
              </dd>
            </div>
            <div className="rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface-alt)]/55 p-4">
              <dt className="text-ui-caption-xs uppercase text-placeholder">
                Who acts next: {handoffSummary.nextActor}
              </dt>
              <dd className="mt-1.5 text-body-sm text-strongest">
                {handoffSummary.nextAction}
              </dd>
            </div>
            <div className="rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface-alt)]/55 p-4">
              <dt className="text-ui-caption-xs uppercase text-placeholder">
                Last confirmed update
              </dt>
              <dd className="mt-1.5 text-body-sm text-strongest">
                {handoffSummary.lastConfirmedUpdate}
              </dd>
            </div>
          </dl>

          {emptyCase && !current && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild variant="primary" appearance="solid" size="md" className="min-h-11">
                <Link href={workspaceHref}>
                  <ButtonLabel>Open workspace</ButtonLabel>
                  <ArrowRightIcon size={15} />
                </Link>
              </Button>
              <Button asChild variant="neutral-light" appearance="outline" size="md" className="min-h-11">
                <Link href="/intake">
                  <ButtonLabel>Start guided intake</ButtonLabel>
                </Link>
              </Button>
            </div>
          )}

          {current && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {current.status.report_digest && (
                <Button
                  variant="primary"
                  appearance="solid"
                  size="md"
                  className="min-h-11"
                  loading={pendingAction === "release-report"}
                  disabled={busy}
                  onClick={() =>
                    void run(async ({ signal, commit }) => {
                      const status = current.status;
                      const reference = status.report_digest!;
                      const binding = `${session}:${status.turn_id}:${reference}`;
                      setView({ ...current, report: null });
                      if (!keys.current.has(binding)) {
                        keys.current.set(binding, crypto.randomUUID());
                      }
                      const report = await releaseReport(
                        session,
                        status.turn_id,
                        reference,
                        keys.current.get(binding)!,
                        { signal }
                      );
                      commit(() => {
                        setView({ account: userId, session, status, report });
                        notify("Report released after fresh verification.");
                      });
                    }, "release-report")
                  }
                >
                  <ShieldCheckIcon size={16} />
                  <ButtonLabel>Check and open reviewed report</ButtonLabel>
                </Button>
              )}
              <Button asChild variant="neutral-light" appearance="outline" size="md" className="min-h-11">
                <Link href={workspaceHref}>
                  <ButtonLabel>
                    {current.report ? "Return to workspace" : "Continue or recover this case"}
                  </ButtonLabel>
                  <ArrowRightIcon size={15} />
                </Link>
              </Button>
            </div>
          )}
        </div>
      )}

      {mode === "comparison" && current && (
        <div className={styles.panel}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2>Current case status</h2>
            <Badge
              variant={
                current.report
                  ? "success"
                  : current.status.status === "failed"
                  ? "danger"
                  : current.status.report_digest
                  ? "warning"
                  : "info"
              }
              appearance="soft"
              size="sm"
              shape="pill"
            >
              {current.report
                ? "Verified & released"
                : current.status.report_digest
                ? "Prepared · held for review"
                : `Turn: ${current.status.status}`}
            </Badge>
          </div>
          <p className="text-body-sm text-body">
            {current.report
              ? "This report was opened after fresh verification."
              : current.status.report_digest
              ? "A report has been prepared. Fresh verification and independent approval are required to open it."
              : "No releasable report is ready for this turn yet. Return to your workspace to add policy details or ask a comparison question, or use guided intake."}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {current.status.report_digest && (
              <Button
                variant="primary"
                appearance="solid"
                size="md"
                className="min-h-11"
                loading={pendingAction === "release-report"}
                disabled={busy}
                onClick={() =>
                  void run(async ({ signal, commit }) => {
                    const status = current.status;
                    const reference = status.report_digest!;
                    const binding = `${session}:${status.turn_id}:${reference}`;
                    setView({ ...current, report: null });
                    if (!keys.current.has(binding)) {
                      keys.current.set(binding, crypto.randomUUID());
                    }
                    const report = await releaseReport(
                      session,
                      status.turn_id,
                      reference,
                      keys.current.get(binding)!,
                      { signal }
                    );
                    commit(() => {
                      setView({ account: userId, session, status, report });
                      notify("Report released after fresh verification.");
                    });
                  }, "release-report")
                }
              >
                <ShieldCheckIcon size={16} />
                <ButtonLabel>Check and open reviewed report</ButtonLabel>
              </Button>
            )}
            <Button asChild variant="neutral-light" appearance="outline" size="md" className="min-h-11">
              <Link href={workspaceHref}>
                <ButtonLabel>
                  {current.report ? "Return to workspace" : "Continue or recover this case"}
                </ButtonLabel>
                <ArrowRightIcon size={15} />
              </Link>
            </Button>
            {!current.report && !current.status.report_digest && (
              <Button asChild variant="neutral-light" appearance="ghost" size="md" className="min-h-11">
                <Link href="/intake">
                  <ButtonLabel>Start guided intake</ButtonLabel>
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}

      {userId && hasValidCase && current && !emptyCase && !autoLoading && !autoError && (
        <HumanReviewPanel
          key={`${userId}:${session}`}
          session={session}
          account={userId}
          busy={busy}
          pendingAction={pendingAction}
          run={run}
          onStatusChange={setHumanReview}
          onStateChange={setHumanReviewState}
          beforeRequest={() => {
            keys.current.clear();
            setView((previous) =>
              previous?.session === session ? { ...previous, report: null } : previous
            );
          }}
        />
      )}

      {notice && (
        <div className="mb-5">
          <InlineAlert
            variant={notice.failed ? "danger" : "info"}
            appearance="soft"
            layout="horizontal"
            role={notice.failed ? "alert" : "status"}
          >
            <InlineAlertContent>
              <InlineAlertDescription className="line-clamp-none">
                {notice.text}
              </InlineAlertDescription>
            </InlineAlertContent>
          </InlineAlert>
        </div>
      )}

      {current?.report && (
        <>
          <article className={styles.panel} aria-label="Released report">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StatusBadge variant="success" size="md" />
                <h2>Your reviewed report</h2>
              </div>
              <span className={styles.verifiedChip}>
                <FileClauseIcon size={13} />
                Source verified
              </span>
            </div>
            <div className="flex flex-col gap-3">
              {current.report.sentences.map((sentence, index) => (
                <div key={index} className={styles.claim}>
                  <p className="text-body-sm text-strongest">{sentence.text}</p>
                  <div className="mt-2.5 flex flex-col gap-2">
                    {sentence.citations.map((citation, i) => (
                      <EvidenceSources key={i} citation={citation} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </article>

          <InlineAlert variant="info" appearance="soft" layout="vertical">
            <InlineAlertIcon>
              <VoiceWaveIcon size={18} accent="sky" />
            </InlineAlertIcon>
            <InlineAlertContent>
              <InlineAlertDescription className="line-clamp-none">
                The voice feature is a private prototype and will use only a synthetic example. This report, its sources and your case will not be sent to it.
              </InlineAlertDescription>
              <div>
                <Button asChild variant="neutral-light" appearance="soft" size="md" className="min-h-11">
                  <Link href="/voice-demo">
                    <ButtonLabel>Open the synthetic voice prototype</ButtonLabel>
                  </Link>
                </Button>
              </div>
            </InlineAlertContent>
          </InlineAlert>
        </>
      )}
    </section>
  );
}

export default function CaseReportView({ mode }: { mode: "comparison" | "handoff" }) {
  const accountId = useWorkspaceAccount();
  return <CaseReportViewInner key={accountId} mode={mode} userId={accountId} />;
}
