"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { WordPill } from "@/components/ui/EditorialText";
import {
  RiAddLine,
  RiFileCopyLine,
  RiHistoryLine,
  RiSendPlane2Line,
  RiEqualizerLine,
} from "@create-ui/assets/icons";
import {
  ArrowRightIcon,
  ChatIcon,
  CheckIcon,
  ChevronDownIcon,
  FileClauseIcon,
  FolderIcon,
  RefreshIcon,
  ShieldCheckIcon,
  SparkBeaconIcon,
  UploadIcon,
  VoiceWaveIcon,
} from "@/components/brand/AssurelyIcons";
import AssurelyMark from "@/components/brand/AssurelyMark";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Chip } from "@/components/createui/chip";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription, InlineAlertIcon } from "@/components/createui/inline-alert";
import { Input } from "@/components/createui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/createui/select";
import { Separator } from "@/components/createui/separator";
import { StatusBadge } from "@/components/createui/status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/createui/tabs";
import {
  getConsents,
  ApiError,
  postMessage,
  reportStatus,
  readSession,
  releaseReport,
  recoverTurn,
  updateConsent,
  type Report,
  type ReportStatus,
} from "@/lib/api-client";
import { scenario, UUID } from "@/lib/api-contracts";
import {
  CASE_CHANGE_EVENT,
  announceWorkspaceCaseChange,
  formatCaseReference,
  normalizeCaseId,
  parseWorkspaceCaseInput,
  readStoredWorkspaceCaseId,
  resolveInitialWorkspaceCase,
  resolveWorkspaceHashNavigation,
  type WorkspaceMode,
  type InitialWorkspaceCase,
} from "@/lib/workspace-case";
import { useCaseTask } from "@/hooks/use-case-task";
import PrivacyControls from "@/components/product/PrivacyControls";
import EvidenceSources from "@/components/product/EvidenceSources";
import SignOutControl from "@/components/auth/SignOutControl";
import PrivatePolicyWorkspace from "@/components/product/PrivatePolicyWorkspace";
import VoiceGuideEntryCard from "@/components/product/VoiceGuideEntryCard";
import WorkspaceSidebar from "@/components/product/WorkspaceSidebar";
import AgentRunPanel from "@/components/product/AgentRunPanel";
import styles from "./workspace.module.css";

const QUESTION_EXAMPLES = [
  "Compare room-rent caps and co-pay trade-offs",
  "How do pre-existing condition waiting periods work?",
  "What changes when I port an existing policy?",
] as const;

export default function Workspace() {
  const [session, setSessionState] = useState("");
  const sessionRef = useRef("");
  const initialCase = useRef<InitialWorkspaceCase | null>(null);
  const [mode, setMode] = useState<WorkspaceMode>("pdf");
  const caseToolsRef = useRef<HTMLDetailsElement>(null);
  const resumeInputRef = useRef<HTMLInputElement>(null);
  const [caseToolsOpen, setCaseToolsOpen] = useState(false);
  const reduceMotion = useReducedMotion();

  function syncModeHash(nextMode: WorkspaceMode) {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.hash = nextMode;
    window.history.replaceState(null, "", url);
  }

  function updateActiveSession(
    nextSessionId: string,
    { replaceHash = false }: { replaceHash?: boolean } = {}
  ) {
    const normalized = normalizeCaseId(nextSessionId);
    if (!normalized) return;
    sessionRef.current = normalized;
    setSessionState(normalized);
    announceWorkspaceCaseChange(normalized);
    if (replaceHash && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.hash = normalized;
      window.history.replaceState(null, "", url);
    }
  }

  function closeCaseTools() {
    if (caseToolsRef.current) {
      caseToolsRef.current.open = false;
    }
    setCaseToolsOpen(false);
  }

  function closeResumeDrawer(restoreFocus = false) {
    setResumeOpen(false);
    setResumeError("");
    if (restoreFocus) {
      caseToolsRef.current?.querySelector("summary")?.focus();
    }
  }

  useEffect(() => {
    let active = true;
    const rawHash = window.location.hash;
    const stored = readStoredWorkspaceCaseId();
    const resolved = initialCase.current ?? resolveInitialWorkspaceCase(
      rawHash,
      () => crypto.randomUUID(),
      stored
    );
    initialCase.current = resolved;
    sessionRef.current = resolved.sessionId;
    announceWorkspaceCaseChange(resolved.sessionId);
    // Keep the generated case ID in account-scoped sessionStorage; never overwrite an empty
    // cold-start URL with #<uuid>, which would force reload/remount into Ask mode.
    queueMicrotask(() => {
      if (!active) return;
      setSessionState(resolved.sessionId);
      setMode(resolved.mode);
    });

    function applyHashFromLocation() {
      const nextHash = window.location.hash;
      const nav = resolveWorkspaceHashNavigation(
        nextHash,
        sessionRef.current,
        () => crypto.randomUUID()
      );
      setMode(nav.mode);
      if (nav.changedSession) {
        sessionRef.current = nav.sessionId;
        setSessionState(nav.sessionId);
        announceWorkspaceCaseChange(nav.sessionId);
      }
    }

    function handleCaseChange(event: Event) {
      const detail = (event as CustomEvent<{ sessionId?: unknown }>).detail;
      if (detail && typeof detail.sessionId === "string") {
        const normalized = normalizeCaseId(detail.sessionId);
        if (normalized && normalized !== sessionRef.current) {
          sessionRef.current = normalized;
          setSessionState(normalized);
        }
      }
    }

    function handleDocumentClick(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      try {
        const targetUrl = new URL(anchor.href, window.location.href);
        if (
          targetUrl.origin === window.location.origin &&
          targetUrl.pathname === window.location.pathname &&
          targetUrl.hash
        ) {
          queueMicrotask(applyHashFromLocation);
          window.setTimeout(applyHashFromLocation, 0);
        }
      } catch {
        /* Ignore malformed hrefs. */
      }
    }

    window.addEventListener("hashchange", applyHashFromLocation);
    window.addEventListener("popstate", applyHashFromLocation);
    window.addEventListener(CASE_CHANGE_EVENT, handleCaseChange);
    document.addEventListener("click", handleDocumentClick);
    return () => {
      active = false;
      window.removeEventListener("hashchange", applyHashFromLocation);
      window.removeEventListener("popstate", applyHashFromLocation);
      window.removeEventListener(CASE_CHANGE_EVENT, handleCaseChange);
      document.removeEventListener("click", handleDocumentClick);
    };
  }, []);

  useEffect(() => {
    if (!caseToolsOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (
        caseToolsRef.current &&
        target instanceof Node &&
        !caseToolsRef.current.contains(target)
      ) {
        closeCaseTools();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [caseToolsOpen]);

  const [resumeOpen, setResumeOpen] = useState(false);
  const [resumeDraft, setResumeDraft] = useState("");
  const [resumeError, setResumeError] = useState("");
  const [copiedId, setCopiedId] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);
  const [consentStatus, setConsentStatus] = useState<"unknown" | "granted" | "missing" | "unavailable">("unknown");
  const consentRevision = useRef(0);
  const processingAllowed = consentStatus === "granted";

  useEffect(() => {
    if (!resumeOpen) return;
    const raf = window.requestAnimationFrame(() => resumeInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [resumeOpen]);

  useEffect(() => {
    if (mode !== "ask") return;
    const controller = new AbortController();
    const revision = consentRevision.current;
    getConsents({ signal: controller.signal })
      .then((consents) => {
        if (controller.signal.aborted || revision !== consentRevision.current) return;
        const granted = consents.some(
          (row) => row.scope === "process_comparison" && row.granted
        );
        setConsentStatus(granted ? "granted" : "missing");
      })
      .catch(() => {
        if (!controller.signal.aborted && revision === consentRevision.current) {
          setConsentStatus("unavailable");
        }
      });
    return () => controller.abort();
  }, [mode]);

  const [question, setQuestion] = useState("");
  const [policy, setPolicy] = useState("");
  const [capability, setCapability] = useState("coverage_options");
  const [age, setAge] = useState("");
  const [date, setDate] = useState("");
  const [transaction, setTransaction] = useState("issue");
  const [basis, setBasis] = useState("individual");
  const [options, setOptions] = useState("");
  const [residency, setResidency] = useState("");
  const [zone, setZone] = useState("");
  const [portability, setPortability] = useState("unknown");
  const [continuity, setContinuity] = useState("unknown");

  type View = {
    session: string;
    reply: string;
    status: ReportStatus | null;
    report: Report | null;
    missing: string[];
    notification: string;
  };
  const [view, setView] = useState<View | null>(null);
  const current = view?.session === session ? view : null;
  const reply = current?.reply ?? "";
  const status = current?.status ?? null;
  const report = current?.report ?? null;

  function patchCase(value: Partial<View>) {
    setView((previous) => ({
      session,
      reply: "",
      status: null,
      report: null,
      missing: [],
      notification: "",
      ...(previous?.session === session ? previous : {}),
      ...value,
    }));
  }

  const { run, busy, notice, notify: setMessage, pendingAction } = useCaseTask(session);
  const message = notice?.text ?? "";
  const failed = notice?.failed ?? false;
  const requests = useRef(new Map<string, string>());
  const [policySectionOpen, setPolicySectionOpen] = useState<string[]>([]);

  function key(binding: string) {
    if (!requests.current.has(binding)) {
      requests.current.set(binding, crypto.randomUUID());
    }
    return requests.current.get(binding)!;
  }

  function startNewCase() {
    const id = crypto.randomUUID();
    updateActiveSession(id, { replaceHash: false });
    syncModeHash(mode);
    setView(null);
    setPolicy("");
    setAge("");
    setDate("");
    setOptions("");
    setQuestion("");
    setResidency("");
    setZone("");
    setPortability("unknown");
    setContinuity("unknown");
    setResumeOpen(false);
    setResumeDraft("");
    setResumeError("");
    setMessage("Started a fresh case. Share your health-cover question whenever you are ready.");
  }

  async function copySessionId() {
    if (!session) return;
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(session);
      setCopyFallback(false);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      setCopyFallback(true);
    }
  }

  return (
    <section className={styles.page}>
      <div className={`${styles.heroBand} ${styles.staggerIn}`}>
        <div className={styles.heroBackdrop} aria-hidden="true" />
        <header className={styles.header}>
          <div className={styles.heroIntro}>
            <div className={styles.eyebrow}>
              <AssurelyMark size={18} variant="light" animated />
              <span className={styles.eyebrowRule} aria-hidden="true" />
              <span>Private Advisory Studio</span>
            </div>
            <h1>Insurance <WordPill tone="gold">workspace</WordPill></h1>
            <p>
              Already have health cover? Read your policy and ask about its conditions. Exploring cover before buying? Ask a question or use guided intake to describe your needs.
            </p>
            <p className="mt-2 text-body-xs text-placeholder">Health questions and private health or life policy documents. Life explanations require matching issued documents and independent review; general life advice and voice support are not available.</p>
          </div>

          <details
            ref={caseToolsRef}
            className={styles.caseTools}
            onToggle={(event) => setCaseToolsOpen(event.currentTarget.open)}
            onBlur={(event) => {
              const nextFocus = event.relatedTarget;
              if (nextFocus instanceof Node && !event.currentTarget.contains(nextFocus)) {
                closeCaseTools();
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                closeCaseTools();
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}
          >
            <summary>
              <FolderIcon size={16} accent="gold" aria-hidden="true" />
              Case and account
              <ChevronDownIcon size={15} className={styles.disclosureIcon} aria-hidden="true" />
            </summary>
            <div className={styles.caseActions}>
              <p className="flex items-center gap-2 text-body-xs font-medium text-strongest">
                <StatusBadge variant={session ? "success" : "info"} size="sm" />
                <span className="font-mono">{formatCaseReference(session)}</span>
              </p>
              <div className={styles.actions}>
                <Button
                  type="button"
                  variant="neutral-light"
                  appearance="ghost"
                  size="md"
                  className="min-h-11"
                  disabled={!session}
                  onClick={() => void copySessionId()}
                  aria-label="Copy full case ID"
                >
                  {copiedId ? <CheckIcon size={14} accent="gold" /> : <RiFileCopyLine />}
                  <ButtonLabel>{copiedId ? "Copied" : "Copy ID"}</ButtonLabel>
                </Button>
                <Button
                  type="button"
                  variant="neutral-light"
                  appearance="ghost"
                  size="md"
                  className="min-h-11"
                  disabled={busy}
                  aria-expanded={resumeOpen}
                  onClick={() => {
                    setResumeOpen((prev) => !prev);
                    setResumeError("");
                    closeCaseTools();
                  }}
                >
                  <RiHistoryLine />
                  <ButtonLabel>Resume case</ButtonLabel>
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  appearance="soft"
                  size="md"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => {
                    startNewCase();
                    closeCaseTools();
                  }}
                >
                  <RiAddLine />
                  <ButtonLabel>New case</ButtonLabel>
                </Button>
              </div>
              {copyFallback && <label className="text-body-xs">Copy this case ID manually
                <input className="mt-1 w-full rounded border p-2" readOnly value={session} onFocus={event => event.target.select()} />
              </label>}
              <div className={styles.actions}>
                <Button asChild variant="neutral-light" appearance="outline" size="md" className="min-h-11">
                  <Link href="/sign-in">
                    <ButtonLabel>Account access</ButtonLabel>
                  </Link>
                </Button>
                <SignOutControl />
              </div>
            </div>
          </details>
        </header>

      </div>

      <AnimatePresence initial={false}>
        {resumeOpen && (
          <motion.div
            key="resume-case-drawer"
            initial={reduceMotion ? false : { opacity: 0, transform: "translateY(-6px)" }}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            exit={reduceMotion ? undefined : { opacity: 0, transform: "translateY(-4px)" }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            className="mb-5 rounded-2xl border border-[var(--ws-line-strong)] bg-[var(--ws-surface)] p-5 shadow-neutral-xs"
          >
            <form
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
              onSubmit={(event) => {
                event.preventDefault();
                const parsed = parseWorkspaceCaseInput(resumeDraft);
                if (!parsed.valid) {
                  setResumeError(parsed.error);
                  return;
                }
                updateActiveSession(parsed.sessionId, { replaceHash: true });
                setView(null);
                setResumeError("");
                setResumeOpen(false);
                setResumeDraft("");
                setMode("ask");
                setMessage(`Opened ${formatCaseReference(parsed.sessionId)}. Refresh case status to view saved updates.`);
              }}
            >
              <Field size="md" invalid={Boolean(resumeError)} className="flex-1">
                <FieldLabel htmlFor="resume-case-input">
                  Paste saved case ID or workspace link
                </FieldLabel>
                <Input
                  ref={resumeInputRef}
                  id="resume-case-input"
                  value={resumeDraft}
                  aria-invalid={Boolean(resumeError) || undefined}
                  placeholder="Paste your 36-character case ID or full URL"
                  onChange={(event) => {
                    setResumeDraft(event.target.value);
                    if (resumeError) setResumeError("");
                  }}
                />
                {resumeError ? (
                  <FieldError>{resumeError}</FieldError>
                ) : (
                  <FieldDescription>
                    Private case access requires the same signed-in account.
                  </FieldDescription>
                )}
              </Field>
              <div className={styles.actions}>
                <Button type="submit" variant="primary" appearance="solid" size="md" className="min-h-11">
                  <FolderIcon size={16} />
                  <ButtonLabel>Open case</ButtonLabel>
                </Button>
                <Button
                  type="button"
                  variant="neutral-light"
                  appearance="ghost"
                  size="md"
                  className="min-h-11"
                  onClick={() => closeResumeDrawer(true)}
                >
                  <ButtonLabel>Cancel</ButtonLabel>
                </Button>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <WorkspaceSidebar
          sessionId={session}
          onNewCase={startNewCase}
        />

      <Tabs
        value={mode}
        onValueChange={(value) => {
          const nextMode = value as WorkspaceMode;
          setMode(nextMode);
          syncModeHash(nextMode);
        }}
        size="md"
        className="min-w-0"
      >
        <TabsList aria-label="What would you like to do?" className={`${styles.modeList} ${styles.staggerIn} ${styles.staggerDelay1}`}>
          <TabsTrigger className={styles.modeChoice} value="pdf" leading={<UploadIcon size={19} />}>
            <span>Read my policy</span>
            <span className={styles.modeDetail}>Upload a policy PDF</span>
          </TabsTrigger>
          <TabsTrigger className={styles.modeChoice} value="ask" leading={<ChatIcon size={19} />}>
            <span>Ask a question</span>
            <span className={styles.modeDetail}>A PDF is optional</span>
          </TabsTrigger>
          <TabsTrigger className={styles.modeChoice} value="voice" leading={<VoiceWaveIcon size={19} />}>
            <span>Talk to Sanjay</span>
            <span className={styles.modeDetail}>Try the AI voice guide</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="pdf" forceMount className="mt-5 data-[state=inactive]:hidden">
          <PrivatePolicyWorkspace />
        </TabsContent>

        <TabsContent value="ask" className="mt-5">
          <div className={`${styles.grid} ${styles.staggerIn}`}>
            <div className={`${styles.panel} ${styles.interactiveCard}`}>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className={styles.sourceChip}>
                  <ChatIcon size={13} accent="sky" aria-hidden="true" />
                  Evidence-backed Q&amp;A
                </span>
              </div>
              <h2 className="mt-2">What would you like to know?</h2>
              <p className="text-body-sm text-placeholder">
                Planning to buy health cover? Ask what to check for your household, budget and existing cover. You can start without a PDF. Guided intake helps you describe your needs one step at a time.
              </p>

              <form
                className="mt-5"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async ({ signal, commit }) => {
                    const consents = await getConsents({ signal });
                    if (
                      !consents.some(
                        (row) => row.scope === "process_comparison" && row.granted
                      )
                    ) {
                      commit(() => setConsentStatus("missing"));
                      throw new Error(
                        "Allow processing for your questions before sending. Saving your profile and updates are separate choices."
                      );
                    }
                    commit(() => setConsentStatus("granted"));
                    const references = policy
                      .split(",")
                      .map((value) => value.trim())
                      .filter(Boolean);
                    if (policy.trim() && (!references.length || !date)) {
                      throw new Error(
                        "Enter the policy references and applicable date supplied for your case."
                      );
                    }
                    const selected = references.length
                      ? scenario({
                          items: references.map((publication_digest) => ({
                            publication_digest,
                            capabilities: [capability],
                            context: {
                              transaction,
                              transaction_date: date,
                              cover_basis: basis,
                              selected_options: options
                                .split("\n")
                                .map((v) => v.trim())
                                .filter(Boolean),
                              entry_age_years: age ? Number(age) : null,
                              residency: residency || null,
                              zone: zone || null,
                              portability:
                                portability === "unknown"
                                  ? null
                                  : portability === "yes",
                              continuity:
                                continuity === "unknown"
                                  ? null
                                  : continuity === "yes",
                            },
                          })),
                        })
                      : undefined;
                    patchCase({ report: null, status: null, reply: "" });
                    const response = await postMessage(
                      session,
                      question.trim(),
                      selected,
                      { signal }
                    );
                    commit(() => {
                      patchCase({
                        reply: response.reply,
                        missing: response.missing_fields,
                        notification: response.notification_status,
                        report: response.output,
                      });
                      setQuestion("");
                      setPolicySectionOpen([]);
                      setMessage(
                        response.delivery_hold
                          ? "Your case is held for review. No report has been released."
                          : "Your response is available."
                      );
                    });
                  }, "send-question");
                }}
              >
                <FieldGroup>
                  <Field size="md">
                    <FieldLabel htmlFor="question">Your question</FieldLabel>
                    <textarea
                      id="question"
                      className={styles.textarea}
                      required
                      disabled={busy}
                      maxLength={4000}
                      placeholder="Ask about room-rent limits, waiting periods, co-payments, or a policy comparison..."
                      value={question}
                      onChange={(event) => setQuestion(event.target.value)}
                    />
                  </Field>

                  <div className="flex flex-wrap items-center gap-2" aria-label="Example questions">
                    {QUESTION_EXAMPLES.map((example) => (
                      <Chip
                        key={example}
                        variant="neutral"
                        appearance="outline"
                        size="md"
                        shape="pill"
                        className="h-auto min-h-11 min-w-0 max-w-full whitespace-normal py-2 text-left [&_[data-slot=chip-action]]:min-w-0 [&_[data-slot=chip-action]]:max-w-full [&_[data-slot=chip-label]]:min-w-0 [&_[data-slot=chip-label]]:break-words"
                        selected={question === example}
                        disabled={busy}
                        onClick={() => setQuestion(example)}
                      >
                        <SparkBeaconIcon size={13} accent="gold" aria-hidden="true" />
                        {example}
                      </Chip>
                    ))}
                  </div>

                  <Accordion
                    type="multiple"
                    value={policySectionOpen}
                    onValueChange={setPolicySectionOpen}
                    appearance="outline-rounded"
                  >
                    <AccordionItem value="specific-policy">
                      <AccordionTrigger icon={<RiEqualizerLine />}>
                        <span>Check a specific policy reference (optional)</span>
                      </AccordionTrigger>
                      <AccordionContent>
                        <p className="text-body-xs text-placeholder leading-relaxed">
                          Use this section when an advisor gives you a reference to a reviewed policy version (up to five comma-separated references). It links the check to that version and its applicable date. Your personal policy number does not go here. You can leave this section empty to ask a general question. To inspect your own PDF, choose Read my policy.
                        </p>

                        <FieldGroup>
                          <Field size="md">
                            <FieldLabel htmlFor="policy">
                              Advisor-supplied policy references, separated by commas
                            </FieldLabel>
                            <Input
                              id="policy"
                              maxLength={350}
                              disabled={busy}
                              placeholder="64-character policy reference digest"
                              value={policy}
                              onChange={(e) => setPolicy(e.target.value)}
                            />
                          </Field>

                          <div className="grid gap-3 sm:grid-cols-2">
                            <Field size="md">
                              <FieldLabel>What would you like to check?</FieldLabel>
                              <Select
                                aria-label="What would you like to check?"
                                selectedKey={capability}
                                onSelectionChange={(val) => setCapability(String(val ?? "coverage_options"))}
                                isDisabled={busy}
                              >
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectGroup>
                                    <SelectItem id="coverage_options">Cover amount options</SelectItem>
                                    <SelectItem id="adult_entry_ages">Adult entry-age terms</SelectItem>
                                    <SelectItem id="base_ped_wait">
                                      Base pre-existing-condition waiting period
                                    </SelectItem>
                                  </SelectGroup>
                                </SelectContent>
                              </Select>
                            </Field>

                            <Field size="md">
                              <FieldLabel htmlFor="policy-date">
                                Applicable issue or renewal date
                              </FieldLabel>
                              <Input
                                id="policy-date"
                                type="date"
                                disabled={busy}
                                value={date}
                                onChange={(e) => setDate(e.target.value)}
                              />
                            </Field>
                          </div>

                          <Accordion type="single" collapsible appearance="ghost-underline">
                            <AccordionItem value="advanced-context">
                              <AccordionTrigger>
                                <span>Additional scenario details (age, zone, portability)</span>
                              </AccordionTrigger>
                              <AccordionContent>
                                <FieldGroup>
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <Field size="md">
                                      <FieldLabel>Policy transaction</FieldLabel>
                                      <Select
                                        aria-label="Policy transaction"
                                        selectedKey={transaction}
                                        onSelectionChange={(val) =>
                                          setTransaction(String(val ?? "issue"))
                                        }
                                        isDisabled={busy}
                                      >
                                        <SelectTrigger>
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectGroup>
                                            <SelectItem id="issue">New issue</SelectItem>
                                            <SelectItem id="renewal">Renewal</SelectItem>
                                          </SelectGroup>
                                        </SelectContent>
                                      </Select>
                                    </Field>

                                    <Field size="md">
                                      <FieldLabel>Cover arrangement</FieldLabel>
                                      <Select
                                        aria-label="Cover arrangement"
                                        selectedKey={basis}
                                        onSelectionChange={(val) =>
                                          setBasis(String(val ?? "individual"))
                                        }
                                        isDisabled={busy}
                                      >
                                        <SelectTrigger>
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectGroup>
                                            <SelectItem id="individual">Individual</SelectItem>
                                            <SelectItem id="family_floater">Family floater</SelectItem>
                                          </SelectGroup>
                                        </SelectContent>
                                      </Select>
                                    </Field>

                                    <Field size="md">
                                      <FieldLabel htmlFor="policy-age">
                                        Entry age in completed years
                                      </FieldLabel>
                                      <Input
                                        id="policy-age"
                                        type="number"
                                        min={0}
                                        max={150}
                                        disabled={busy}
                                        value={age}
                                        onChange={(e) => setAge(e.target.value)}
                                      />
                                    </Field>

                                    <Field size="md">
                                      <FieldLabel htmlFor="policy-zone">
                                        Zone stated in the policy schedule
                                      </FieldLabel>
                                      <Input
                                        id="policy-zone"
                                        maxLength={100}
                                        disabled={busy}
                                        value={zone}
                                        onChange={(e) => setZone(e.target.value)}
                                      />
                                    </Field>

                                    <Field size="md">
                                      <FieldLabel htmlFor="policy-residency">
                                        Residency classification stated in the policy
                                      </FieldLabel>
                                      <Input
                                        id="policy-residency"
                                        maxLength={100}
                                        disabled={busy}
                                        value={residency}
                                        onChange={(e) => setResidency(e.target.value)}
                                      />
                                    </Field>

                                    <Field size="md">
                                      <FieldLabel>Is this a portability case?</FieldLabel>
                                      <Select
                                        aria-label="Is this a portability case?"
                                        selectedKey={portability}
                                        onSelectionChange={(val) =>
                                          setPortability(String(val ?? "unknown"))
                                        }
                                        isDisabled={busy}
                                      >
                                        <SelectTrigger>
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectGroup>
                                            <SelectItem id="unknown">Unknown</SelectItem>
                                            <SelectItem id="yes">Yes</SelectItem>
                                            <SelectItem id="no">No</SelectItem>
                                          </SelectGroup>
                                        </SelectContent>
                                      </Select>
                                    </Field>

                                    <Field size="md">
                                      <FieldLabel>Is continuity credit confirmed?</FieldLabel>
                                      <Select
                                        aria-label="Is continuity credit confirmed?"
                                        selectedKey={continuity}
                                        onSelectionChange={(val) =>
                                          setContinuity(String(val ?? "unknown"))
                                        }
                                        isDisabled={busy}
                                      >
                                        <SelectTrigger>
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectGroup>
                                            <SelectItem id="unknown">Unknown</SelectItem>
                                            <SelectItem id="yes">Yes</SelectItem>
                                            <SelectItem id="no">No</SelectItem>
                                          </SelectGroup>
                                        </SelectContent>
                                      </Select>
                                    </Field>
                                  </div>

                                  <Field size="md">
                                    <FieldLabel htmlFor="policy-options">
                                      Selected options, one per line
                                    </FieldLabel>
                                    <textarea
                                      id="policy-options"
                                      rows={3}
                                      className={styles.textarea}
                                      maxLength={2000}
                                      disabled={busy}
                                      value={options}
                                      onChange={(e) => setOptions(e.target.value)}
                                    />
                                  </Field>
                                </FieldGroup>
                              </AccordionContent>
                            </AccordionItem>
                          </Accordion>
                        </FieldGroup>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>

                  <div className="rounded-2xl border border-[var(--ws-line)] bg-[var(--ws-gold-soft)]/55 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 text-body-sm font-semibold text-strongest">
                        <ShieldCheckIcon size={16} accent="gold" aria-hidden="true" />
                        <span>Permission to process your question</span>
                      </h3>
                      {processingAllowed && (
                        <Badge variant="success" appearance="soft" size="sm" shape="pill">
                          Processing allowed
                        </Badge>
                      )}
                    </div>
                    <p id="question-consent-details" className="mt-1.5 text-body-xs leading-relaxed text-body">
                      Assurely needs permission to use the health and family details you send. Saving your profile, updates and voice sharing are separate choices. You can withdraw access in Privacy controls. Existing reports and audit records are retained.
                    </p>
                    {consentStatus === "unavailable" && (
                      <p className="mt-2 text-body-xs font-medium text-error-strong" role="status">
                        Permission status could not be checked right now. You can still retry allowing processing before sending.
                      </p>
                    )}
                    <Button
                      type="button"
                      variant="neutral-light"
                      appearance="outline"
                      size="md"
                      className="mt-3 min-h-11"
                      aria-describedby="question-consent-details"
                      loading={pendingAction === "allow-consent"}
                      disabled={busy || !UUID.test(session)}
                      onClick={() =>
                        void run(async ({ signal, commit }) => {
                          consentRevision.current += 1;
                          await updateConsent("process_comparison", "grant", { signal });
                          commit(() => {
                            setConsentStatus("granted");
                            setMessage("Processing allowed for your questions. You can send your question now.");
                          });
                        }, "allow-consent")
                      }
                    >
                      <ShieldCheckIcon size={15} accent="sky" />
                      <ButtonLabel>
                        {processingAllowed ? "Confirm permission again" : "Allow processing for my questions"}
                      </ButtonLabel>
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="submit"
                      variant="primary"
                      appearance="solid"
                      size="lg"
                      className="min-h-11"
                      loading={pendingAction === "send-question"}
                      disabled={busy || !UUID.test(session) || !question.trim()}
                    >
                      <RiSendPlane2Line />
                      <ButtonLabel>Send question</ButtonLabel>
                    </Button>
                    <Button asChild variant="neutral-light" appearance="ghost" size="md" className="min-h-11">
                      <Link href="/intake">
                        <ButtonLabel>Prefer guided step-by-step intake?</ButtonLabel>
                      </Link>
                    </Button>
                  </div>
                  {message && mode === "ask" && (
                    <InlineAlert
                      variant={failed ? "danger" : "info"}
                      appearance="soft"
                      layout="horizontal"
                      role={failed ? "alert" : "status"}
                    >
                      <InlineAlertIcon>
                        <ShieldCheckIcon size={18} />
                      </InlineAlertIcon>
                      <InlineAlertContent>
                        <InlineAlertDescription className="line-clamp-none">
                          {message}
                        </InlineAlertDescription>
                      </InlineAlertContent>
                    </InlineAlert>
                  )}
                </FieldGroup>
              </form>

              <div className="mt-5">
                <AgentRunPanel
                  busy={busy}
                  sessionId={session}
                  processingAllowed={processingAllowed}
                  reply={reply}
                  missing={current?.missing ?? []}
                  notification={current?.notification ?? "none"}
                  status={status}
                  report={report}
                />
              </div>

              {reply && (
                <div className={styles.reply} aria-live="polite">
                  {reply}
                </div>
              )}

              {Boolean(current?.missing.length) && (
                <div className="mt-4">
                  <InlineAlert variant="info" appearance="soft" role="status">
                    <InlineAlertContent>
                      <InlineAlertDescription className="line-clamp-none">
                        More profile details are needed. Answer the service&apos;s follow-up question to continue.
                      </InlineAlertDescription>
                    </InlineAlertContent>
                  </InlineAlert>
                </div>
              )}

              {current?.notification === "queued" && (
                <div className="mt-3">
                  <InlineAlert variant="info" appearance="outline">
                    <InlineAlertContent>
                      <InlineAlertDescription className="line-clamp-none">
                        The review notification was acknowledged by the configured receiver. This is not report approval.
                      </InlineAlertDescription>
                    </InlineAlertContent>
                  </InlineAlert>
                </div>
              )}

              {["failed", "unconfigured"].includes(current?.notification ?? "") && (
                <div className="mt-3">
                  <InlineAlert variant="warning" appearance="soft">
                    <InlineAlertContent>
                      <InlineAlertDescription className="line-clamp-none">
                        The review notification could not be confirmed. Your report stays held; no advisor contact is promised.
                      </InlineAlertDescription>
                    </InlineAlertContent>
                  </InlineAlert>
                </div>
              )}
            </div>

            <aside className={`${styles.panel} ${styles.interactiveCard}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2>Your case</h2>
                <span className={styles.sourceChip}>
                  {formatCaseReference(session)}
                </span>
              </div>

              <p className="text-body-xs text-placeholder">
                Open Case and account to copy this case ID or resume a saved case. Use the same signed-in account to access it.
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  appearance="outline"
                  size="md"
                  className="min-h-11"
                  loading={pendingAction === "refresh-status"}
                  disabled={busy || !UUID.test(session)}
                  onClick={() =>
                    void run(async ({ signal, commit }) => {
                      patchCase({ report: null });
                      try {
                        const result = await reportStatus(session, { signal });
                        commit(() => patchCase({ status: result }));
                      } catch (error) {
                        if (error instanceof ApiError && error.status === 404) {
                          commit(() => {
                            patchCase({ status: null });
                            setMessage("No turn is available for this case, or the case is unavailable to this account.");
                          });
                          return;
                        }
                        throw error;
                      }
                    }, "refresh-status")
                  }
                >
                  <RefreshIcon size={15} />
                  <ButtonLabel>Refresh case status</ButtonLabel>
                </Button>
                <Button
                  variant="neutral-light"
                  appearance="outline"
                  size="md"
                  className="min-h-11"
                  loading={pendingAction === "check-activity"}
                  disabled={busy || !UUID.test(session)}
                  onClick={() =>
                    void run(async ({ signal, commit }) => {
                      patchCase({ report: null });
                      const result = await readSession(session, { signal });
                      commit(() =>
                        setMessage(
                          `Case activity: ${result.status}. Report access is checked separately.`
                        )
                      );
                    }, "check-activity")
                  }
                >
                  <ButtonLabel>Check case activity</ButtonLabel>
                </Button>
                <Button
                  variant="neutral-light"
                  appearance="ghost"
                  size="md"
                  className="min-h-11"
                  disabled={busy}
                  onClick={startNewCase}
                >
                  <RiAddLine />
                  <ButtonLabel>New case</ButtonLabel>
                </Button>
              </div>

              {status && (
                <div className={styles.status}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>Turn status</strong>
                    <Badge
                      variant={
                        status.status === "complete"
                          ? "success"
                          : status.status === "failed"
                          ? "danger"
                          : "info"
                      }
                      appearance="soft"
                      size="sm"
                      shape="pill"
                    >
                      {status.status}
                    </Badge>
                  </div>
                  <p className="mt-2 text-body-xs text-body">
                    {report
                      ? "Your report is open after fresh verification."
                      : status.report_digest
                      ? "Report prepared. Independent review is required before release."
                      : "No report is available for release."}
                  </p>
                  {status.report_digest && (
                    <div className="mt-3">
                      <Button
                        variant="primary"
                        appearance="solid"
                        size="md"
                        className="min-h-11"
                        loading={pendingAction === "release-report"}
                        disabled={busy}
                        onClick={() =>
                          void run(async ({ signal, commit }) => {
                            patchCase({ report: null });
                            const result = await releaseReport(
                              session,
                              status.turn_id,
                              status.report_digest!,
                              key(`release:${session}:${status.turn_id}:${status.report_digest}`),
                              { signal }
                            );
                            commit(() => {
                              patchCase({ report: result, reply: "" });
                              setMessage("Report released after fresh verification.");
                            });
                          }, "release-report")
                        }
                      >
                        <ShieldCheckIcon size={16} />
                        <ButtonLabel>Check and open reviewed report</ButtonLabel>
                      </Button>
                    </div>
                  )}
                  {status.status === "running" && (
                    <div className="mt-3">
                      <Accordion type="single" collapsible appearance="ghost-underline">
                        <AccordionItem value="interrupted-turn">
                          <AccordionTrigger>
                            <span>Interrupted case?</span>
                          </AccordionTrigger>
                          <AccordionContent>
                            <p className="text-body-xs text-body">
                              Close an interrupted turn to send a new question. A live turn cannot be closed here.
                            </p>
                            <div>
                              <Button
                                variant="neutral-light"
                                appearance="outline"
                                size="md"
                                className="min-h-11"
                                loading={pendingAction === "recover-turn"}
                                disabled={busy}
                                onClick={() =>
                                  void run(async ({ signal, commit }) => {
                                    patchCase({ report: null });
                                    await recoverTurn(
                                      session,
                                      status.turn_id,
                                      key(`recover:${session}:${status.turn_id}`),
                                      { signal }
                                    );
                                    const result = await reportStatus(session, { signal });
                                    commit(() => {
                                      patchCase({ status: result });
                                      setMessage(
                                        "Interrupted turn closed. You can send a new question."
                                      );
                                    });
                                  }, "recover-turn")
                                }
                              >
                                <ButtonLabel>Close interrupted turn</ButtonLabel>
                              </Button>
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                      </Accordion>
                    </div>
                  )}
                </div>
              )}

              <Separator className="my-5" />

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="neutral-light" appearance="soft" size="md" className="min-h-11">
                  <Link href={session ? `/comparison#${session}` : "/comparison"}>
                    <FileClauseIcon size={15} accent="sky" />
                    <ButtonLabel>Open report view</ButtonLabel>
                  </Link>
                </Button>
                <Button asChild variant="neutral-light" appearance="soft" size="md" className="min-h-11">
                  <Link href={session ? `/handoff#${session}` : "/handoff"}>
                    <ShieldCheckIcon size={15} accent="gold" />
                    <ButtonLabel>Review status</ButtonLabel>
                  </Link>
                </Button>
                <Button asChild variant="neutral-light" appearance="ghost" size="md" className="min-h-11">
                  <Link href="/advisor">
                    <ButtonLabel>Advisor workspace (reviewers only)</ButtonLabel>
                    <ArrowRightIcon size={14} />
                  </Link>
                </Button>
              </div>

              <div className="mt-4">
                <PrivacyControls />
              </div>
            </aside>
          </div>

          {report && (
            <article className={`${styles.panel} mt-5`} aria-label="Released report">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2>Your reviewed report</h2>
                <span className={styles.verifiedChip}>
                  <CheckIcon size={13} />
                  Fresh verification passed
                </span>
              </div>
              <div className="flex flex-col gap-3">
                {report.sentences?.map((sentence, index) => (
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
          )}
        </TabsContent>

        <TabsContent value="voice" className="mt-5 flex flex-col gap-5">
          <VoiceGuideEntryCard sessionId={session} />
        </TabsContent>
      </Tabs>
      </div>

      {message && mode !== "ask" && (
        <div className="mt-4">
          <InlineAlert
            variant={failed ? "danger" : "info"}
            appearance="soft"
            layout="horizontal"
            role={failed ? "alert" : "status"}
          >
            <InlineAlertIcon>
              <ShieldCheckIcon size={18} />
            </InlineAlertIcon>
            <InlineAlertContent>
              <InlineAlertDescription className="line-clamp-none">
                {message}
              </InlineAlertDescription>
            </InlineAlertContent>
          </InlineAlert>
        </div>
      )}


    </section>
  );
}
