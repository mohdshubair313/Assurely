"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  RiAddLine,
  RiArrowRightLine,
  RiChat3Line,
  RiCheckLine,
  RiFileCopyLine,
  RiFileTextLine,
  RiFileUploadLine,
  RiFolderOpenLine,
  RiHistoryLine,
  RiRefreshLine,
  RiSendPlane2Line,
  RiShieldCheckLine,
  RiEqualizerLine,
  RiSparklingLine,
  RiVoiceprintLine,
} from "@create-ui/assets/icons";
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
  formatCaseReference,
  parseWorkspaceCaseInput,
  resolveInitialWorkspaceCase,
  type WorkspaceMode,
} from "@/lib/workspace-case";
import { useCaseTask } from "@/hooks/use-case-task";
import PrivacyControls from "@/components/product/PrivacyControls";
import EvidenceSources from "@/components/product/EvidenceSources";
import SignOutControl from "@/components/auth/SignOutControl";
import PrivatePolicyWorkspace from "@/components/product/PrivatePolicyWorkspace";
import VoiceGuideEntryCard from "@/components/product/VoiceGuideEntryCard";
import styles from "./workspace.module.css";

function subscribeHash(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

const QUESTION_EXAMPLES = [
  "Compare room-rent caps and co-pay trade-offs",
  "How do pre-existing condition waiting periods work?",
  "What changes when I port an existing policy?",
] as const;

export default function Workspace() {
  const restored = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash.slice(1),
    () => ""
  );
  const session = UUID.test(restored) ? restored.toLowerCase() : "";

  function setSession(value: string) {
    const url = new URL(window.location.href);
    url.hash = value;
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }

  const [mode, setMode] = useState<WorkspaceMode>("pdf");
  const initializedRef = useRef(false);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    let mounted = true;
    const resolved = resolveInitialWorkspaceCase(window.location.hash, () =>
      crypto.randomUUID()
    );
    if (resolved.autoInitialized) {
      const url = new URL(window.location.href);
      url.hash = resolved.sessionId;
      window.history.replaceState(null, "", url);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
    queueMicrotask(() => {
      if (mounted && resolved.mode !== "pdf") {
        setMode(resolved.mode);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const [resumeOpen, setResumeOpen] = useState(false);
  const [resumeDraft, setResumeDraft] = useState("");
  const [resumeError, setResumeError] = useState("");
  const [copiedId, setCopiedId] = useState(false);
  const [consentStatus, setConsentStatus] = useState<"unknown" | "granted" | "missing">("unknown");

  useEffect(() => {
    if (mode !== "ask") return;
    const controller = new AbortController();
    getConsents({ signal: controller.signal })
      .then((consents) => {
        if (controller.signal.aborted) return;
        const granted = consents.some(
          (row) => row.scope === "process_comparison" && row.granted
        );
        setConsentStatus(granted ? "granted" : "missing");
      })
      .catch(() => {
        /* Keep unknown quietly if unauthenticated or offline; submit re-checks cleanly. */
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

  const { run, busy, notice, notify: setMessage } = useCaseTask(session);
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
    setSession(id);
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
    if (!session || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(session);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      /* Clipboard access unavailable. */
    }
  }

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <Badge variant="primary" appearance="soft" size="sm" shape="pill">
            YOUR COVER, UNDERSTOOD
          </Badge>
          <h1>Your health-cover workspace.</h1>
          <p>
            Upload your policy PDF, ask coverage questions, or talk with Sanjay — with every figure tied to its source and review status.
          </p>
        </div>

        <div className="flex flex-col items-start gap-2.5 sm:items-end">
          <div className={styles.actions}>
            <Button asChild variant="neutral-light" appearance="outline" size="sm">
              <Link href="/sign-in">
                <ButtonLabel>Account access</ButtonLabel>
              </Link>
            </Button>
            <SignOutControl />
          </div>

          {/* Active case session bar — replaces raw UUID cold-start jargon */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-light bg-static px-3 py-2 shadow-neutral-2xs">
            <span className="inline-flex items-center gap-1.5 text-body-xs font-medium text-strongest">
              <StatusBadge variant={session ? "success" : "info"} size="sm" />
              <span className="font-numeric">{formatCaseReference(session)}</span>
            </span>
            <Button
              type="button"
              variant="neutral-light"
              appearance="ghost"
              size="xs"
              disabled={!session}
              onClick={() => void copySessionId()}
              aria-label="Copy full case ID"
            >
              {copiedId ? <RiCheckLine /> : <RiFileCopyLine />}
              <ButtonLabel>{copiedId ? "Copied" : "Copy ID"}</ButtonLabel>
            </Button>
            <Button
              type="button"
              variant="neutral-light"
              appearance="ghost"
              size="xs"
              disabled={busy}
              onClick={() => {
                setResumeOpen((prev) => !prev);
                setResumeError("");
              }}
            >
              <RiHistoryLine />
              <ButtonLabel>Resume case</ButtonLabel>
            </Button>
            <Button
              type="button"
              variant="primary"
              appearance="soft"
              size="xs"
              disabled={busy}
              onClick={startNewCase}
            >
              <RiAddLine />
              <ButtonLabel>New case</ButtonLabel>
            </Button>
          </div>
        </div>
      </header>

      <AnimatePresence initial={false}>
        {resumeOpen && (
          <motion.div
            key="resume-case-drawer"
            initial={reduceMotion ? false : { opacity: 0, transform: "translateY(-6px)" }}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            exit={reduceMotion ? undefined : { opacity: 0, transform: "translateY(-4px)" }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            className="mb-5 rounded-2xl border border-light bg-static p-5 shadow-neutral-xs"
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
                setSession(parsed.sessionId);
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
                <Button type="submit" variant="primary" appearance="solid" size="md">
                  <RiFolderOpenLine />
                  <ButtonLabel>Open case</ButtonLabel>
                </Button>
                <Button
                  type="button"
                  variant="neutral-light"
                  appearance="ghost"
                  size="md"
                  onClick={() => {
                    setResumeOpen(false);
                    setResumeError("");
                  }}
                >
                  <ButtonLabel>Cancel</ButtonLabel>
                </Button>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Primary guided 3-mode workspace switcher */}
      <Tabs
        value={mode}
        onValueChange={(value) => setMode(value as WorkspaceMode)}
        size="md"
      >
        <TabsList aria-label="Workspace modes" className="mb-2">
          <TabsTrigger value="pdf" leading={<RiFileUploadLine />}>
            Understand your policy PDF
          </TabsTrigger>
          <TabsTrigger value="ask" leading={<RiChat3Line />}>
            Ask / check specific policy
          </TabsTrigger>
          <TabsTrigger value="voice" leading={<RiVoiceprintLine />}>
            Talk to Sanjay
          </TabsTrigger>
        </TabsList>

        <TabsContent value="pdf" className="mt-4 flex flex-col gap-5">
          <PrivatePolicyWorkspace />

          {/* Compact connected entry footer for Sanjay & general questions */}
          <div className="flex flex-col gap-3 rounded-2xl border border-light bg-static p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <StatusBadge variant="info" size="md" />
              <p className="text-body-xs text-body">
                Prefer to ask a general health-cover question or speak with Sanjay, Assurely&apos;s AI insurance guide?
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="neutral-light"
                appearance="outline"
                size="sm"
                onClick={() => setMode("ask")}
              >
                <RiChat3Line />
                <ButtonLabel>Ask a general question</ButtonLabel>
              </Button>
              <Button
                type="button"
                variant="primary"
                appearance="soft"
                size="sm"
                onClick={() => setMode("voice")}
              >
                <RiVoiceprintLine />
                <ButtonLabel>Talk to Sanjay</ButtonLabel>
              </Button>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="ask" className="mt-4">
          <div className={styles.grid}>
            <div className={styles.panel}>
              <h2>Start with your question</h2>
              <p className="text-body-sm text-placeholder">
                Messages are sent to the advisory service. Share only the health-cover details needed for your case.
              </p>

              <div
                className={
                  consentStatus === "granted"
                    ? "mt-4 rounded-xl border border-success-weak bg-success-weakest p-4"
                    : "mt-4 rounded-xl border border-warning-weak bg-static p-4"
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <RiShieldCheckLine
                      className={
                        consentStatus === "granted"
                          ? "size-4 text-success-base"
                          : "size-4 text-primary-base"
                      }
                      aria-hidden="true"
                    />
                    <h3 className="text-body-sm font-semibold text-strongest">
                      Permission to process your question
                    </h3>
                  </div>
                  <Badge
                    variant={consentStatus === "granted" ? "success" : "warning"}
                    appearance="soft"
                    size="sm"
                    shape="pill"
                  >
                    {consentStatus === "granted"
                      ? "Processing allowed"
                      : "Confirm before sending"}
                  </Badge>
                </div>
                <p className="mt-1.5 text-body-xs leading-relaxed text-body">
                  Allow Assurely to process the health and family details you submit for health-cover guidance. This does not enable saved-profile memory, updates or voice sharing. You can withdraw below; existing reports and audit records are retained.
                </p>
                <div className="mt-3">
                  <Button
                    type="button"
                    variant={consentStatus === "granted" ? "neutral-light" : "primary"}
                    appearance={consentStatus === "granted" ? "outline" : "soft"}
                    size="sm"
                    disabled={busy || !UUID.test(session)}
                    onClick={() =>
                      void run(async ({ signal, commit }) => {
                        await updateConsent("process_comparison", "grant", { signal });
                        commit(() => {
                          setConsentStatus("granted");
                          setMessage(
                            "Processing allowed for your questions. You can send your question below."
                          );
                        });
                      })
                    }
                  >
                    {consentStatus === "granted" ? <RiCheckLine /> : <RiShieldCheckLine />}
                    <ButtonLabel>
                      {consentStatus === "granted"
                        ? "Processing allowed · confirm again if withdrawn"
                        : "Allow processing for my questions"}
                    </ButtonLabel>
                  </Button>
                </div>
              </div>

              <form
                className="mt-4"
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
                        "Allow processing for your questions above before sending. Saving your profile and updates remain separate choices."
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
                  });
                }}
              >
                <FieldGroup>
                  <div className="flex flex-wrap items-center gap-2" aria-label="Example questions">
                    {QUESTION_EXAMPLES.map((example) => (
                      <Chip
                        key={example}
                        variant="neutral"
                        appearance="outline"
                        size="md"
                        shape="pill"
                        selected={question === example}
                        disabled={busy}
                        onClick={() => setQuestion(example)}
                      >
                        <RiSparklingLine aria-hidden="true" />
                        {example}
                      </Chip>
                    ))}
                  </div>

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
                          Use the policy reference supplied by your advisor (up to five comma-separated references). Missing or unmatched details stay under review.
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

                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="submit"
                      variant="primary"
                      appearance="solid"
                      size="lg"
                      loading={busy}
                      disabled={busy || !UUID.test(session) || !question.trim()}
                    >
                      <RiSendPlane2Line />
                      <ButtonLabel>Send question</ButtonLabel>
                    </Button>
                    <Button asChild variant="neutral-light" appearance="ghost" size="md">
                      <Link href="/intake">
                        <ButtonLabel>Prefer guided step-by-step intake?</ButtonLabel>
                      </Link>
                    </Button>
                  </div>
                </FieldGroup>
              </form>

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

            <aside className={styles.panel}>
              <div className="flex items-center justify-between gap-2">
                <h2>Your case</h2>
                <Badge variant="primary" appearance="soft" size="sm" shape="pill">
                  {formatCaseReference(session)}
                </Badge>
              </div>

              <p className="text-body-xs text-placeholder">
                Keep this case identifier to return later. Private case access requires the same signed-in account.
              </p>

              <Field size="sm" className="mt-4">
                <FieldLabel htmlFor="case-id">Case identifier</FieldLabel>
                <Input
                  id="case-id"
                  disabled={busy}
                  value={session}
                  maxLength={36}
                  onChange={(event) => {
                    const next = event.target.value.trim();
                    if (UUID.test(next)) {
                      setSession(next.toLowerCase());
                      setView(null);
                    }
                  }}
                />
                <FieldDescription>
                  Automatically initialized when you open the workspace.
                </FieldDescription>
              </Field>

              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  appearance="outline"
                  size="md"
                  disabled={busy || !UUID.test(session)}
                  onClick={() =>
                    void run(async ({ signal, commit }) => {
                      patchCase({ report: null });
                      const result = await reportStatus(session, { signal });
                      commit(() => patchCase({ status: result }));
                    })
                  }
                >
                  <RiRefreshLine />
                  <ButtonLabel>Refresh case status</ButtonLabel>
                </Button>
                <Button
                  variant="neutral-light"
                  appearance="outline"
                  size="md"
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
                    })
                  }
                >
                  <ButtonLabel>Check case activity</ButtonLabel>
                </Button>
                <Button
                  variant="neutral-light"
                  appearance="ghost"
                  size="md"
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
                          })
                        }
                      >
                        <RiShieldCheckLine />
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
                                size="sm"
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
                                  })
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

              <Separator className="my-4" />

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="neutral-light" appearance="soft" size="sm">
                  <Link href={`/comparison#${session}`}>
                    <RiFileTextLine />
                    <ButtonLabel>Open report view</ButtonLabel>
                  </Link>
                </Button>
                <Button asChild variant="neutral-light" appearance="soft" size="sm">
                  <Link href={`/handoff#${session}`}>
                    <RiShieldCheckLine />
                    <ButtonLabel>Review status</ButtonLabel>
                  </Link>
                </Button>
                <Button asChild variant="neutral-light" appearance="ghost" size="sm">
                  <Link href="/advisor">
                    <ButtonLabel>Advisor workspace</ButtonLabel>
                    <RiArrowRightLine />
                  </Link>
                </Button>
              </div>

              <div className="mt-4">
                <PrivacyControls />
              </div>
            </aside>
          </div>
        </TabsContent>

        <TabsContent value="voice" className="mt-4 flex flex-col gap-5">
          <VoiceGuideEntryCard sessionId={session} />
        </TabsContent>
      </Tabs>

      {message && (
        <div className="mt-4">
          <InlineAlert
            variant={failed ? "danger" : "info"}
            appearance="soft"
            layout="horizontal"
            role={failed ? "alert" : "status"}
          >
            <InlineAlertIcon>
              <RiShieldCheckLine />
            </InlineAlertIcon>
            <InlineAlertContent>
              <InlineAlertDescription className="line-clamp-none">
                {message}
              </InlineAlertDescription>
            </InlineAlertContent>
          </InlineAlert>
        </div>
      )}

      {report && (
        <article className={`${styles.panel} mt-5`} aria-label="Released report">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2>Your reviewed report</h2>
            <Badge variant="success" appearance="soft" size="sm" shape="pill">
              Fresh verification passed
            </Badge>
          </div>
          <div className="flex flex-col gap-3">
            {report.sentences?.map((sentence, index) => (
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
      )}
    </section>
  );
}
