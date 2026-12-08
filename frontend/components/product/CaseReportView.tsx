"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@clerk/nextjs";
import {
  RiArrowLeftLine,
  RiArrowRightLine,
  RiFileTextLine,
  RiRefreshLine,
  RiShieldCheckLine,
  RiVoiceprintLine,
} from "@create-ui/assets/icons";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription, InlineAlertIcon } from "@/components/createui/inline-alert";
import { Input } from "@/components/createui/input";
import { StatusBadge } from "@/components/createui/status-badge";
import { reportStatus, releaseReport, type Report, type ReportStatus } from "@/lib/api-client";
import { UUID } from "@/lib/api-contracts";
import { formatCaseReference } from "@/lib/workspace-case";
import { useCaseTask } from "@/hooks/use-case-task";
import EvidenceSources from "./EvidenceSources";
import HumanReviewPanel from "./HumanReviewPanel";
import styles from "@/app/(product)/workspace/workspace.module.css";

const subscribe = (callback: () => void) => {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
};

export default function CaseReportView({ mode }: { mode: "comparison" | "handoff" }) {
  const { userId } = useAuth();
  const session = useSyncExternalStore(
    subscribe,
    () => window.location.hash.slice(1),
    () => ""
  );
  const [view, setView] = useState<{
    account: string | null | undefined;
    session: string;
    status: ReportStatus;
    report: Report | null;
  } | null>(null);
  const current = view?.session === session && view.account === userId ? view : null;
  const { run, busy, notice, notify } = useCaseTask(`${userId ?? ""}:${session}`);
  const keys = useRef(new Map<string, string>());

  function select(value: string) {
    const url = new URL(window.location.href);
    url.hash = value;
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    setView(null);
  }

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <Badge variant="primary" appearance="soft" size="sm" shape="pill">
            {mode === "comparison" ? "YOUR NEEDS, SIDE BY SIDE" : "CASE REVIEW STATUS"}
          </Badge>
          <h1>{mode === "comparison" ? "Keep the evidence close." : "Follow your case."}</h1>
          <p>
            {mode === "comparison"
              ? "Open only the reviewed report for your case. Each statement keeps its sources and verification dates."
              : "Check the current turn and report preparation. A prepared report does not confirm advisor contact or delivery."}
          </p>
        </div>

        <Button asChild variant="neutral-light" appearance="outline" size="md">
          <Link href={UUID.test(session) ? `/workspace#${session}` : "/workspace"}>
            <RiArrowLeftLine />
            <ButtonLabel>Your workspace</ButtonLabel>
          </Link>
        </Button>
      </header>

      <div className={styles.panel}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2>Find your case</h2>
          {UUID.test(session) && (
            <Badge variant="primary" appearance="soft" size="sm" shape="pill">
              {formatCaseReference(session)}
            </Badge>
          )}
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async ({ signal, commit }) => {
              setView(null);
              const status = await reportStatus(session, { signal });
              commit(() => setView({ account: userId, session, status, report: null }));
            });
          }}
        >
          <FieldGroup>
            <Field size="md">
              <FieldLabel htmlFor="report-case">Case identifier</FieldLabel>
              <Input
                id="report-case"
                maxLength={36}
                required
                disabled={busy}
                placeholder="Paste your 36-character case identifier"
                value={session}
                onChange={(event) => select(event.target.value.trim())}
              />
              <FieldDescription>
                Use the same signed-in account that owns the case.{" "}
                <Link href="/sign-in" className="text-primary-base underline">
                  Account access
                </Link>
              </FieldDescription>
            </Field>

            {!UUID.test(session) && (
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
                    to start one, or paste an existing case ID above.
                  </InlineAlertDescription>
                </InlineAlertContent>
              </InlineAlert>
            )}

            <div>
              <Button
                type="submit"
                variant="primary"
                appearance="solid"
                size="md"
                disabled={busy || !UUID.test(session)}
                loading={busy}
              >
                <RiRefreshLine />
                <ButtonLabel>Check current status</ButtonLabel>
              </Button>
            </div>
          </FieldGroup>
        </form>
      </div>

      {current && (
        <div className={styles.panel}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2>Current case status</h2>
            <Badge
              variant={
                current.status.status === "complete"
                  ? "success"
                  : current.status.status === "failed"
                  ? "danger"
                  : "info"
              }
              appearance="soft"
              size="sm"
              shape="pill"
            >
              Turn: {current.status.status}
            </Badge>
          </div>
          <p className="text-body-sm text-body">
            {current.report
              ? "This report was opened after fresh verification."
              : current.status.report_digest
              ? "A report has been prepared. Fresh verification and independent approval are required to open it."
              : "No report is available for this turn."}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {current.status.report_digest && (
              <Button
                variant="primary"
                appearance="solid"
                size="md"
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
                  })
                }
              >
                <RiShieldCheckLine />
                <ButtonLabel>Check and open reviewed report</ButtonLabel>
              </Button>
            )}
            <Button asChild variant="neutral-light" appearance="outline" size="md">
              <Link href={`/workspace#${session}`}>
                <ButtonLabel>Continue or recover this case</ButtonLabel>
                <RiArrowRightLine />
              </Link>
            </Button>
          </div>
        </div>
      )}

      {userId && UUID.test(session) && (
        <HumanReviewPanel
          key={`${userId}:${session}`}
          session={session}
          account={userId}
          busy={busy}
          run={run}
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
              <Badge variant="success" appearance="soft" size="sm" shape="pill" leading={<RiFileTextLine />}>
                Source verified
              </Badge>
            </div>
            <div className="flex flex-col gap-3">
              {current.report.sentences.map((sentence, index) => (
                <div key={index} className={styles.claim}>
                  <p className="text-body-sm text-strongest">{sentence.text}</p>
                  <div className="mt-2 flex flex-col gap-2">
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
              <RiVoiceprintLine />
            </InlineAlertIcon>
            <InlineAlertContent>
              <InlineAlertDescription className="line-clamp-none">
                The voice feature is a private prototype and will use only a synthetic example. This report, its sources and your case will not be sent to it.
              </InlineAlertDescription>
              <div>
                <Button asChild variant="neutral-light" appearance="soft" size="md">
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
