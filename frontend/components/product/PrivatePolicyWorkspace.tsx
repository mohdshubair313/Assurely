"use client";

import { useRef, useState } from "react";
import { RiAddLine } from "@create-ui/assets/icons";
import {
  AlertIcon,
  ExternalLinkIcon,
  FileClauseIcon,
  FolderIcon,
  HeartPulseIcon,
  LockIcon,
  RefreshIcon,
  ShieldCheckIcon,
  TrashIcon,
  UploadIcon,
} from "@/components/brand/AssurelyIcons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Checkbox } from "@/components/createui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription, InlineAlertIcon } from "@/components/createui/inline-alert";
import { Input } from "@/components/createui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem } from "@/components/createui/select";
import { Separator } from "@/components/createui/separator";
import { StatusBadge } from "@/components/createui/status-badge";
import { useCaseTask } from "@/hooks/use-case-task";
import { usePrivateWorkspaceReady } from "@/hooks/use-private-workspace-ready";
import { updateConsent } from "@/lib/api-client";
import {
  createPrivatePolicy,
  loadPrivatePolicies,
  loadPrivatePolicy,
  processPrivateDocument,
  privateRequest,
  uploadPrivateDocument,
  type PrivatePolicy,
} from "@/lib/private-policy-api";
import styles from "@/app/(product)/workspace/workspace.module.css";
import { cn } from "@/lib/utils";
import PrivatePolicyConversation from "./PrivatePolicyConversation";
import PolicyFolderBrowser from "./PolicyFolderBrowser";
import MedicalDisclosures, { type MedicalInput } from "./MedicalDisclosures";

export function PolicyChoice({
  label,
  value,
  choices,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  choices: { id: string; name: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <Field size="md">
      <FieldLabel>{label}</FieldLabel>
      <Select
        aria-label={label}
        selectedKey={value || null}
        onSelectionChange={(key) => onChange(String(key ?? ""))}
        isDisabled={disabled}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {choices.map((choice) => (
              <SelectItem id={choice.id} key={choice.id}>
                {choice.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}

export default function PrivatePolicyWorkspace() {
  const ready = usePrivateWorkspaceReady();
  const [policies, setPolicies] = useState<PrivatePolicy[]>([]);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [consented, setConsented] = useState(false);
  const [productKind, setProductKind] = useState("health");
  const [productUin, setProductUin] = useState("");
  const [wordingVersion, setWordingVersion] = useState("");
  const [selectedOption, setSelectedOption] = useState("");
  const [employer, setEmployer] = useState(false);
  const [kind, setKind] = useState("wording");
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [memberName, setMemberName] = useState("");
  const [memberStart, setMemberStart] = useState("");
  const [medical, setMedical] = useState<MedicalInput>({ items: [], complete: false });
  const [uploadPhase, setUploadPhase] = useState<"idle" | "uploading" | "processing">("idle");
  const [confirmRemoveDocId, setConfirmRemoveDocId] = useState<string | null>(null);
  const [needsLoadConsent, setNeedsLoadConsent] = useState(false);
  const [noticeStep, setNoticeStep] = useState<"step1" | "step2" | "step3" | "delete" | null>(null);
  const canCreate = Boolean(name.trim() && consented && (productKind !== "life" ||
    (productUin.trim() && wordingVersion.trim() && selectedOption.trim())));
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const keys = useRef(new Map<string, string>());
  const createKeyByPolicy = useRef(new Map<string, string>());
  const uploadKeyByDoc = useRef(new Map<string, string>());
  const { run, busy, notice, notify, pendingAction } = useCaseTask(`private-policy:${selected}`);
  const policy = policies.find((item) => item.id === selected) ?? null;

  const REVIEW_STATE_LABELS: Record<string, string> = {
    approved: "Approved",
    assigned: "In review",
    pending: "Review requested",
    revoked: "Approval withdrawn",
  };
  const DOCUMENT_STATE_LABELS: Record<string, string> = {
    uploaded: "Uploaded",
    processing: "Processing",
    ready: "Ready",
    failed: "Needs attention",
  };
  const DOCUMENT_KIND_LABELS: Record<string, string> = {
    wording: "Policy wording",
    schedule: "Personal schedule",
    cis: "Customer Information Sheet",
    endorsement: "Endorsement",
    employer: "Employer benefit document",
    claim_history: "Claim history",
  };

  const key = (scope: string) => {
    if (!keys.current.has(scope)) keys.current.set(scope, crypto.randomUUID());
    return keys.current.get(scope)!;
  };

  const replace = (value: PrivatePolicy) =>
    setPolicies((previous) => [...previous.filter((item) => item.id !== value.id), value]);

  const selectPolicy = (value: string) => {
    setSelected(value);
    setFile(null);
    setMemberName("");
    setMemberStart("");
    setUploadPhase("idle");
    setConfirmRemoveDocId(null);
    setMedical({ items: [], complete: false });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const clearSelectedFile = () => {
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const loadPolicies = (grantConsentFirst = false) => {
    setNoticeStep("step1");
    void run(async ({ signal, commit }) => {
      if (grantConsentFirst) {
        await updateConsent(
          productKind === "life" ? "process_life_policy" : "process_comparison",
          "grant",
          { signal }
        );
      }
      try {
        const result = await loadPrivatePolicies(signal);
        commit(() => {
          setNeedsLoadConsent(false);
          setPolicies(result);
          notify(result.length ? "Your policy folders are up to date." : "No saved policies found for this account.");
        });
      } catch (error) {
        const text = error instanceof Error ? error.message : "";
        if (/policy-processing purpose|permission|consent/i.test(text)) {
          commit(() => setNeedsLoadConsent(true));
        }
        throw error;
      }
    }, "load");
  };

  const noticeAlert = notice ? (
    <div className="mt-4">
      <InlineAlert
        variant={notice.failed ? "danger" : "info"}
        appearance="soft"
        role={notice.failed ? "alert" : "status"}
      >
        <InlineAlertContent>
          <InlineAlertDescription className="line-clamp-none">
            {notice.text}
          </InlineAlertDescription>
        </InlineAlertContent>
      </InlineAlert>
    </div>
  ) : null;

  const hasReadyDocument = Boolean(
    policy?.documents.some((document) => document.state === "ready")
  );
  const hasFailedDocument = Boolean(
    policy?.documents.some((document) => document.state === "failed")
  );
  const hasProcessingDocument = Boolean(
    uploadPhase !== "idle" ||
      policy?.documents.some(
        (document) =>
          document.state === "uploaded" || document.state === "processing"
      )
  );
  const hasSchedule = Boolean(
    policy?.documents.some(
      (document) => document.kind === "schedule" && document.state === "ready"
    )
  );
  const hasWording = Boolean(
    policy?.documents.some(
      (document) => document.kind === "wording" && document.state === "ready"
    )
  );
  const hasMembers = Boolean(policy && policy.members.length > 0);
  const isReviewHeld = Boolean(
    policy?.review && policy.review.state !== "approved"
  );

  const steps = [
    {
      label: "Policy & privacy",
      detail: "Create or load a private policy record.",
    },
    {
      label: "Upload PDFs",
      detail: "Upload searchable policy wording and your personal schedule.",
    },
    {
      label: "Covered members",
      detail: "Add each covered family member before asking questions.",
    },
    {
      label: "Ask questions",
      detail: "Ask about waiting periods, bills, or cross-check your CIS.",
    },
  ];

  const activeStepIndex = !policy
    ? 0
    : !hasReadyDocument
    ? 1
    : !hasMembers
    ? 2
    : 3;
  const activeStep = steps[activeStepIndex];

  const documentStateSummary = hasProcessingDocument
    ? {
        variant: "info" as const,
        label: "Uploading & processing",
        detail: "Extracting searchable pages from your PDF.",
      }
    : hasFailedDocument
    ? {
        variant: "danger" as const,
        label: "Unsupported PDF",
        detail:
          "At least one uploaded file could not be read as searchable text. Retry with a searchable PDF or remove it.",
      }
    : hasReadyDocument
    ? {
        variant: isReviewHeld ? ("warning" as const) : ("success" as const),
        label: isReviewHeld ? "Evidence ready · review held" : "Evidence ready",
        detail: isReviewHeld
          ? "Searchable pages are ready. Policy-specific conclusions stay held until independent review approval."
          : hasWording && hasSchedule
          ? "Wording and personal schedule are ready."
          : "Searchable policy document is ready.",
      }
    : {
        variant: "warning" as const,
        label: "Missing document",
        detail: "No searchable policy PDF uploaded yet.",
      };

  return (
    <section className={`${styles.panel} ${styles.staggerIn}`} aria-labelledby="private-policy-heading">
      <div className="flex flex-col gap-4 border-b border-[var(--ws-line)] pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <div
            aria-hidden="true"
            className="grid size-12 shrink-0 place-items-center rounded-2xl border border-[#e7c47e]/35 bg-gradient-to-br from-[#0c316d] to-[#164781] text-[#fff0cf] shadow-sm"
          >
            <UploadIcon size={22} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={styles.sourceChip}>
                <LockIcon size={12} accent="sky" aria-hidden="true" />
                Private to your account
              </span>
              <span className={styles.verifiedChip}>
                <ShieldCheckIcon size={12} aria-hidden="true" />
                Source-cited output
              </span>
            </div>
            <h2 id="private-policy-heading" className="mt-2">
              Understand your own policy
            </h2>
            <p className="text-body-sm text-placeholder">
              Upload your policy wording and personal schedule, then choose health or life insurance below. Ask about the applicable conditions and inspect the supporting page and verification date. Missing evidence and conditions needing review stay visible.
            </p>
            <p className="mt-2 text-body-xs text-placeholder">Your documents stay private to your account. Extracted terms require independent review before policy-specific answers. For health policies, save your understanding of each supported topic after reading its reviewed answer.</p>
          </div>
        </div>
      </div>

      {/* Single current PDF step indicator */}
      <div
        aria-label="Current private policy step"
        className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c39445]/45 bg-[var(--ws-gold-soft)]/70 px-4 py-3 text-body-xs text-strongest"
      >
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid size-6 shrink-0 place-items-center rounded-full bg-[#0c316d] text-ui-control-xs font-semibold text-[#fff0cf]"
          >
            {activeStepIndex + 1}
          </span>
          <div>
            <p className="font-semibold">
              Step {activeStepIndex + 1} of {steps.length}: {activeStep.label}
            </p>
            <p className="text-body-xs text-body">{activeStep.detail}</p>
          </div>
        </div>
        {policy && (
          <Badge
            variant={documentStateSummary.variant}
            appearance="soft"
            size="sm"
            shape="pill"
          >
            {documentStateSummary.label}
          </Badge>
        )}
      </div>

      <div className="mt-5 flex flex-col gap-5">
        <Accordion type="single" collapsible appearance="outline-rounded">
          <AccordionItem value="retention-details">
            <AccordionTrigger icon={<ShieldCheckIcon size={16} accent="sky" />}>
              <span>Privacy and document retention</span>
            </AccordionTrigger>
            <AccordionContent>
              <p className="text-body-xs leading-relaxed text-body">
                Choose the insurance type and read its processing purpose before granting permission. Files are not added to shared policy knowledge or sent to a voice provider. Withdrawing processing permission blocks further access; deleting a private policy erases its files, member details, conversation and learning progress. Minimal audit identifiers remain. Document purpose: {productKind === "life" ? "private-life-documents-2026-12-25" : "private-documents-2026-12-02"}.
              </p>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        {/* Step 1: Create or select policy */}
        <div className={styles.subPanel}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className={`${styles.verifiedChip} shrink-0 whitespace-nowrap`}>Step 1</span>
              <h3 className="text-body-md font-semibold text-strongest">
                Create or open a private policy
              </h3>
            </div>
            {policies.length > 0 && (
              <Badge variant="neutral" appearance="outline" size="xs" shape="pill">
                {policies.length} loaded
              </Badge>
            )}
          </div>

          <div className="mb-4">
            <PolicyFolderBrowser
              policies={policies}
              selectedId={selected}
              onSelect={selectPolicy}
              onLoad={() => loadPolicies(false)}
              loading={pendingAction === "load"}
              disabled={busy || !ready}
            />
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              setNoticeStep("step1");
              void run(async ({ signal, commit }) => {
                if (!consented) {
                  throw new Error("Read and accept private-document processing first.");
                }
                const trimmedName = name.trim();
                const trimmedUin = productUin.trim();
                const trimmedVersion = wordingVersion.trim();
                const trimmedOption = selectedOption.trim();
                const createScope = `create:${trimmedName}:${employer}:${productKind}:${trimmedUin}:${trimmedVersion}:${trimmedOption}`;
                await updateConsent(productKind === "life" ? "process_life_policy" : "process_comparison", "grant", { signal });
                const result = await createPrivatePolicy(
                  trimmedName,
                  employer,
                  key(createScope),
                  signal,
                  productKind === "life" ? { product_kind: "life", product_uin: trimmedUin, wording_version: trimmedVersion, selected_option: trimmedOption } : undefined
                );
                commit(() => {
                  createKeyByPolicy.current.set(result.id, createScope);
                  setNeedsLoadConsent(false);
                  replace(result);
                  selectPolicy(result.id);
                  setName("");
                });
              }, "create");
            }}
          >
            <FieldGroup>
              <PolicyChoice label="Insurance type" value={productKind} choices={[{ id: "health", name: "Health insurance" }, { id: "life", name: "Life insurance" }]} disabled={!ready || busy} onChange={value => { setProductKind(value); setConsented(false); setEmployer(false); }} />
              {productKind === "life" && <>
                <p className="text-sm">Life documents require separate permission. We process the wording, issued schedule and details you submit to explain independently reviewed terms. This does not authorize voice sharing or health comparisons.</p>
                <Field><FieldLabel htmlFor="life-uin">Product UIN</FieldLabel><Input id="life-uin" disabled={!ready || busy} required maxLength={80} value={productUin} onChange={e => setProductUin(e.target.value)} /></Field>
                <Field><FieldLabel htmlFor="life-version">Wording version</FieldLabel><Input id="life-version" disabled={!ready || busy} required maxLength={100} value={wordingVersion} onChange={e => setWordingVersion(e.target.value)} /></Field>
                <Field><FieldLabel htmlFor="life-option">Issued policy option</FieldLabel><Input id="life-option" disabled={!ready || busy} required maxLength={150} value={selectedOption} onChange={e => setSelectedOption(e.target.value)} /></Field>
              </>}
              <Field size="md">
                <FieldLabel htmlFor="private-policy-name">Name this policy</FieldLabel>
                <Input
                  id="private-policy-name"
                  disabled={!ready || busy}
                  required
                  maxLength={100}
                  placeholder="For example, My family health cover"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                <FieldDescription>
                  Use any label you recognise. This is not your policy number.
                </FieldDescription>
              </Field>

              <div className="flex flex-col gap-3 rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface)] p-4">
                <Field orientation="horizontal" className="items-start whitespace-normal">
                  <Checkbox
                    id="private-employer"
                    disabled={productKind === "life" || !ready || busy}
                    variant="primary"
                    size="sm"
                    checked={employer}
                    onCheckedChange={(checked) => setEmployer(checked === true)}
                  />
                  <FieldLabel htmlFor="private-employer" className="font-normal leading-snug">
                    This is employer-provided cover
                  </FieldLabel>
                </Field>

                <Field orientation="horizontal" className="items-start whitespace-normal">
                  <Checkbox
                    id="private-consent"
                    disabled={!ready || busy}
                    variant="primary"
                    size="sm"
                    checked={consented}
                    onCheckedChange={(checked) => setConsented(checked === true)}
                  />
                  <FieldLabel htmlFor="private-consent" className="font-normal leading-snug">
                    I allow processing and private storage of these policy documents
                  </FieldLabel>
                </Field>
              </div>

              <div className={styles.actions}>
                <Button
                  variant="primary"
                  appearance="solid"
                  size="md"
                  className="min-h-11"
                  loading={pendingAction === "create"}
                  disabled={!ready || busy || !canCreate}
                  type="submit"
                >
                  <RiAddLine />
                  <ButtonLabel>Create private policy</ButtonLabel>
                </Button>
                {policies.length > 0 && <Button
                  variant="neutral-light"
                  appearance="outline"
                  size="md"
                  className="min-h-11"
                  disabled={busy || !ready}
                  loading={pendingAction === "load"}
                  type="button"
                  onClick={() => loadPolicies(false)}
                >
                  <FolderIcon size={16} />
                  <ButtonLabel>Load my policies</ButtonLabel>
                </Button>}
              </div>
              {!canCreate && <p className="text-body-xs text-placeholder">Enter a policy label and allow document processing{productKind === "life" ? ", then complete the issued policy details" : ""} to create a record.</p>}
            </FieldGroup>
          </form>

          {needsLoadConsent && (
            <div className="mt-4">
              <InlineAlert variant="warning" appearance="soft" layout="vertical" role="status">
                <InlineAlertContent>
                  <InlineAlertDescription className="line-clamp-none">
                    Allow {productKind === "life" ? "life" : "health"} policy document processing before loading your saved folders. You can withdraw this choice later in Privacy and consent.
                  </InlineAlertDescription>
                  <div className="mt-2">
                    <Button
                      type="button"
                      variant="primary"
                      appearance="outline"
                      size="md"
                      className="min-h-11"
                      loading={pendingAction === "load"}
                      disabled={busy || !ready}
                      onClick={() => loadPolicies(true)}
                    >
                      <ShieldCheckIcon size={15} />
                      <ButtonLabel>Allow processing &amp; load my policies</ButtonLabel>
                    </Button>
                  </div>
                </InlineAlertContent>
              </InlineAlert>
            </div>
          )}

          {(!policy || noticeStep === "step1") && noticeAlert}

          {policies.length > 0 && (
            <div className="mt-4 border-t border-[var(--ws-line)] pt-4">
              <PolicyChoice
                label="Selected private policy"
                value={selected}
                choices={policies}
                onChange={selectPolicy}
                disabled={busy}
              />
            </div>
          )}
        </div>

        {policy && (
          <div key={policy.id} className="flex flex-col gap-5">
            {/* Active Policy Summary Banner */}
            <div className="flex flex-col gap-2 rounded-2xl border border-[#c39445]/35 bg-gradient-to-r from-[var(--ws-sky-soft)]/70 via-[var(--ws-surface)] to-[var(--ws-gold-soft)]/70 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    variant={
                      hasFailedDocument
                        ? "danger"
                        : hasReadyDocument && !isReviewHeld
                        ? "success"
                        : "info"
                    }
                    size="md"
                  />
                  <h3 className="font-display text-heading-h5 font-normal text-strongest">
                    {policy.name}
                  </h3>
                </div>
                <p className="mt-1 text-body-xs text-body">
                  Policy revision {policy.revision}. Source review:{" "}
                  {policy.review?.state ? (REVIEW_STATE_LABELS[policy.review.state] ?? "Review pending") : "Not requested yet"}. {documentStateSummary.detail}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className={styles.sourceChip}>
                  {policy.documents.length} document{policy.documents.length === 1 ? "" : "s"}
                </span>
                <span className={styles.verifiedChip}>
                  {policy.members.length} member{policy.members.length === 1 ? "" : "s"}
                </span>
              </div>
            </div>

            {/* Real-Data-Only Policy KPI Strip & Observed Pipeline (Stitch Workspace Layout) */}
            {(() => {
              const readyDocs = policy.documents.filter((doc) => doc.state === "ready").length;
              const failedDocs = policy.documents.filter((doc) => doc.state === "failed").length;
              const pendingDocs = Math.max(0, policy.documents.length - readyDocs - failedDocs);
              const totalSlots = Math.max(1, policy.documents.length);
              const hasWordingDoc = policy.documents.some((doc) => doc.kind === "wording");
              const hasScheduleDoc = policy.documents.some((doc) => doc.kind === "schedule");
              const hasCisDoc = policy.documents.some((doc) => doc.kind === "cis");
              const reviewLabel = policy.review?.state
                ? (REVIEW_STATE_LABELS[policy.review.state] ?? "Review pending")
                : "Not requested";
              const reviewApproved = policy.review?.state === "approved";
              const reviewHeld = policy.review?.state === "pending" || policy.review?.state === "assigned" || policy.review?.state === "revoked";
              return (
                <div className="grid gap-4 lg:grid-cols-[1fr_290px]">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <article className="flex flex-col justify-between gap-2.5 rounded-lg border border-[var(--ws-line)] bg-[var(--ws-surface)] p-3.5">
                      <div className="flex flex-col gap-1">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ws-muted)] whitespace-nowrap">
                          Documents ready
                        </span>
                        <span className="w-fit whitespace-nowrap rounded-full bg-[var(--ws-sky-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[#3B6B5F] dark:text-[#7FB0B2]">
                          {policy.documents.length === 0 ? "No uploads" : "Uploaded files"}
                        </span>
                      </div>
                      <div>
                        <p className="font-mono text-2xl font-semibold leading-none tabular-nums text-[var(--ws-ink)]">
                          {readyDocs} / {policy.documents.length}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-[var(--ws-muted)] whitespace-nowrap">
                          {failedDocs > 0 ? `${failedDocs} failed · ` : ""}{pendingDocs} pending
                        </p>
                      </div>
                      <div
                        className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--ws-surface-alt)]"
                        aria-hidden="true"
                      >
                        <div className="h-full bg-[#3B6B5F]" style={{ width: `${(readyDocs / totalSlots) * 100}%` }} />
                        <div className="h-full bg-[#C79246]" style={{ width: `${(pendingDocs / totalSlots) * 100}%` }} />
                        <div className="h-full bg-[#9E4738]" style={{ width: `${(failedDocs / totalSlots) * 100}%` }} />
                      </div>
                    </article>

                    <article className="flex flex-col justify-between gap-2.5 rounded-lg border border-[var(--ws-line)] bg-[var(--ws-surface)] p-3.5">
                      <div className="flex flex-col gap-1">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ws-muted)] whitespace-nowrap">
                          Policy revision
                        </span>
                        <span className="w-fit whitespace-nowrap rounded-full bg-[var(--ws-surface-alt)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--ws-muted)]">
                          {(policy.product_kind ?? "health") === "life" ? "Life policy" : "Health policy"}
                        </span>
                      </div>
                      <div>
                        <p className="font-mono text-2xl font-semibold leading-none tabular-nums text-[var(--ws-ink)]">
                          Rev {policy.revision}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-[var(--ws-muted)] whitespace-nowrap">
                          {policy.employer ? "Employer cover" : "Personal cover"}
                        </p>
                      </div>
                      <p className="font-mono text-[11px] text-[var(--ws-muted)] whitespace-nowrap">
                        Wording {hasWordingDoc ? "✓" : "—"} · Sched {hasScheduleDoc ? "✓" : "—"}
                      </p>
                    </article>

                    <article className="flex flex-col justify-between gap-2.5 rounded-lg border border-[var(--ws-line)] bg-[var(--ws-surface)] p-3.5">
                      <div className="flex flex-col gap-1">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ws-muted)] whitespace-nowrap">
                          Covered members
                        </span>
                        <span className="w-fit whitespace-nowrap rounded-full bg-[var(--ws-surface-alt)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--ws-muted)]">
                          User input
                        </span>
                      </div>
                      <div>
                        <p className="font-mono text-2xl font-semibold leading-none tabular-nums text-[var(--ws-ink)]">
                          {policy.members.length}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-[var(--ws-muted)] whitespace-nowrap">
                          {policy.members.length === 0 ? "Add member below" : "Active on record"}
                        </p>
                      </div>
                      <p className="font-mono text-[11px] text-[var(--ws-muted)] whitespace-nowrap">
                        CIS {hasCisDoc ? "uploaded" : "optional"}
                      </p>
                    </article>

                    <article className="flex flex-col justify-between gap-2.5 rounded-lg border border-[var(--ws-line)] bg-[var(--ws-surface)] p-3.5">
                      <div className="flex flex-col gap-1">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ws-muted)] whitespace-nowrap">
                          Source review
                        </span>
                        <span
                          className={cn(
                            "w-fit whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[11px] font-medium",
                            reviewApproved
                              ? "bg-[#EAF3F0] text-[#3B6B5F] dark:bg-[#1b332e] dark:text-[#8fd0be]"
                              : reviewHeld
                              ? "bg-[#F8E8E4] text-[#9E4738] dark:bg-[#3a201b] dark:text-[#e6a094]"
                              : "bg-[#FAF0DD] text-[#8A5E1E] dark:bg-[#2b251b] dark:text-[#dfb169]"
                          )}
                        >
                          {reviewApproved ? "Released" : reviewHeld ? "Needs review" : "Pending"}
                        </span>
                      </div>
                      <div>
                        <p className="text-[15px] font-semibold leading-snug text-[var(--ws-ink)]">
                          {reviewLabel}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-[var(--ws-muted)] whitespace-nowrap">
                          Independent gate
                        </p>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ws-surface-alt)]" aria-hidden="true">
                        <div
                          className={cn(
                            "h-full",
                            reviewApproved ? "w-full bg-[#3B6B5F]" : reviewHeld ? "w-1/2 bg-[#9E4738]" : "w-1/6 bg-[#C79246]"
                          )}
                        />
                      </div>
                    </article>
                  </div>

                  {/* Observed Pipeline & Audit Rail (strictly live state, zero fake timestamps) */}
                  <aside
                    aria-label="Observed policy pipeline"
                    className="flex flex-col gap-3 rounded-lg border border-[var(--ws-line)] bg-[var(--ws-surface)] p-3.5"
                  >
                    <div className="border-b border-[var(--ws-line)] pb-2">
                      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ws-ink)]">
                        Observed pipeline
                      </p>
                      <p className="font-mono text-[11px] text-[var(--ws-muted)]">
                        Live state · Rev {policy.revision}
                      </p>
                    </div>
                    <ul className="flex flex-col gap-2 text-xs">
                      <li className="flex items-start gap-2">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[#3B6B5F]" aria-hidden="true" />
                        <span className="min-w-0 flex-1 text-[var(--ws-ink)]">
                          <strong className="font-medium">Policy record</strong>
                          <span className="block truncate font-mono text-[11px] text-[var(--ws-muted)]" title={policy.name}>
                            {policy.name}
                          </span>
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span
                          className={cn(
                            "mt-1.5 size-1.5 shrink-0 rounded-full",
                            hasWordingDoc ? "bg-[#3B6B5F]" : "bg-[#C79246]"
                          )}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 text-[var(--ws-ink)]">
                          <strong className="font-medium">Policy wording</strong>
                          <span className="block font-mono text-[11px] text-[var(--ws-muted)]">
                            {hasWordingDoc ? "On record" : "Upload recommended"}
                          </span>
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span
                          className={cn(
                            "mt-1.5 size-1.5 shrink-0 rounded-full",
                            hasScheduleDoc ? "bg-[#3B6B5F]" : "bg-[#C79246]"
                          )}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 text-[var(--ws-ink)]">
                          <strong className="font-medium">Personal schedule</strong>
                          <span className="block font-mono text-[11px] text-[var(--ws-muted)]">
                            {hasScheduleDoc ? "On record" : "Upload recommended"}
                          </span>
                        </span>
                      </li>
                      {policy.documents.slice(0, 3).map((doc) => (
                        <li key={doc.id} className="flex items-start gap-2 border-t border-[var(--ws-line)] pt-2">
                          <span
                            className={cn(
                              "mt-1.5 size-1.5 shrink-0 rounded-full",
                              doc.state === "ready" ? "bg-[#3B6B5F]" : doc.state === "failed" ? "bg-[#9E4738]" : "bg-[#C79246]"
                            )}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span
                              className="block truncate font-mono text-[11px] font-medium text-[var(--ws-ink)]"
                              title={doc.filename}
                            >
                              {`${doc.kind.replace(/_/g, " ")} · ${doc.filename}`}
                            </span>
                            <span className="block font-mono text-[11px] text-[var(--ws-muted)]">
                              {doc.pages}p · {DOCUMENT_STATE_LABELS[doc.state] ?? "Processing"}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </aside>
                </div>
              );
            })()}

            {/* Step 2: Upload policy PDFs */}
            <div className={styles.subPanel}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className={`${styles.verifiedChip} shrink-0 whitespace-nowrap`}>Step 2</span>
                  <h3 className="text-body-md font-semibold text-strongest">
                    Upload policy documents
                  </h3>
                </div>
                <span className="text-body-xs text-placeholder">
                  Wording + personal schedule recommended
                </span>
              </div>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  setNoticeStep("step2");
                  void run(async ({ signal, commit }) => {
                    if (!file) throw new Error("Choose a PDF first.");
                    const uploadScope = `upload:${policy.id}:${kind}:${file.name.trim()}:${file.size}:${file.lastModified}`;
                    let uploaded = false;
                    commit(() => setUploadPhase("uploading"));
                    try {
                      const document = await uploadPrivateDocument(
                        policy.id,
                        kind,
                        file,
                        key(uploadScope),
                        signal
                      );
                      uploaded = true;
                      uploadKeyByDoc.current.set(document.id, uploadScope);
                      commit(() => setUploadPhase("processing"));
                      await processPrivateDocument(policy.id, document.id, signal);
                      commit(() => clearSelectedFile());
                    } finally {
                      commit(() => setUploadPhase("idle"));
                      if (uploaded && !signal.aborted) {
                        try {
                          const refreshed = await loadPrivatePolicy(policy.id, signal);
                          commit(() => replace(refreshed));
                        } catch {
                          /* Keep the primary upload/processing error visible; user can load policies manually. */
                        }
                      }
                    }
                  }, "upload");
                }}
              >
                <FieldGroup>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <PolicyChoice
                      label="Document type"
                      value={kind}
                      choices={[
                        { id: "wording", name: "Policy wording" },
                        { id: "schedule", name: "Personal schedule" },
                        { id: "cis", name: "Customer Information Sheet (optional)" },
                        { id: "endorsement", name: "Endorsement" },
                        { id: "employer", name: "Employer benefit document" },
                        { id: "claim_history", name: "Claim history" },
                      ]}
                      onChange={setKind}
                      disabled={busy}
                    />

                    <div
                      className={cn(styles.dropzone, isDragging && styles.dropzoneActive)}
                      onDragOver={(event) => {
                        event.preventDefault();
                        if (!isDragging) setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={(event) => {
                        event.preventDefault();
                        setIsDragging(false);
                        const dropped = event.dataTransfer.files?.[0];
                        if (dropped) setFile(dropped);
                      }}
                    >
                      <div className="flex w-full items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="grid size-8 shrink-0 place-items-center rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface)] text-[#187cb8]"
                        >
                          <UploadIcon size={16} accent="sky" />
                        </span>
                        <span className="text-body-xs font-medium text-strongest">
                          {isDragging ? "Drop your PDF to stage it" : "Drag & drop a PDF, or pick below"}
                        </span>
                      </div>
                      <Field size="md" className="w-full">
                        <FieldLabel htmlFor="private-policy-file">Choose a policy PDF</FieldLabel>
                        <Input
                          ref={fileInputRef}
                          id="private-policy-file"
                          type="file"
                          disabled={!ready || busy}
                          accept="application/pdf,.pdf"
                          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                        />
                        <FieldDescription>
                          Searchable PDF, up to 4 MiB and 100 pages. Upload wording for the policy rules and your personal schedule for cover amounts, members and dates. CIS is optional.
                        </FieldDescription>
                      </Field>
                    </div>
                  </div>

                  {file && (
                    <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#c39445]/35 bg-[var(--ws-surface)] px-3.5 py-2.5 text-body-xs text-strongest shadow-2xs">
                      <FileClauseIcon size={16} accent="gold" className="shrink-0" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
                      <span className="font-mono text-placeholder">
                        {Math.max(1, Math.round(file.size / 1024))} KB
                      </span>
                      <Button
                        type="button"
                        variant="neutral-light"
                        appearance="ghost"
                        size="sm"
                        className="min-h-11"
                        disabled={busy}
                        aria-label="Clear selected PDF"
                        onClick={clearSelectedFile}
                      >
                        <ButtonLabel>Clear</ButtonLabel>
                      </Button>
                    </div>
                  )}

                  <div>
                    <Button
                      type="submit"
                      variant="primary"
                      appearance="solid"
                      size="md"
                      className="min-h-11"
                      loading={pendingAction === "upload"}
                      disabled={!file || busy}
                    >
                      <UploadIcon size={16} />
                      <ButtonLabel>
                        {uploadPhase === "uploading"
                          ? "Uploading PDF…"
                          : uploadPhase === "processing"
                          ? "Processing PDF…"
                          : "Upload and process PDF"}
                      </ButtonLabel>
                    </Button>
                    {policy.review?.state === "approved" && (
                      <p className="mt-2 text-body-xs text-body">
                        Uploading or removing a PDF starts a new policy revision and resets the current review approval.
                      </p>
                    )}
                  </div>
                </FieldGroup>
              </form>

              {policy.documents.length > 0 && (
                <ul
                  aria-label="Private policy documents"
                  className="mt-4 flex flex-col gap-2.5"
                >
                  {policy.documents.map((document) => (
                    <li
                      key={document.id}
                      className="flex flex-col gap-2.5 rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface)] p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <FileClauseIcon size={16} accent="sky" className="shrink-0" aria-hidden="true" />
                          <strong className="truncate text-body-sm text-strongest">
                            {document.filename}
                          </strong>
                          <Badge
                            variant={
                              document.state === "ready"
                                ? "success"
                                : document.state === "failed"
                                ? "danger"
                                : "warning"
                            }
                            appearance="soft"
                            size="sm"
                            shape="pill"
                          >
                            {DOCUMENT_STATE_LABELS[document.state] ?? "Pending"}
                          </Badge>
                        </div>
                        <p className="mt-1 text-body-xs text-placeholder">
                          {DOCUMENT_KIND_LABELS[document.kind] ?? document.kind} · {document.pages} {document.pages === 1 ? "page" : "pages"}. {document.next_action}
                          {document.state !== "ready" && document.attempts >= 3
                            ? " Maximum of 3 processing attempts reached. Remove this file and upload a corrected PDF."
                            : ""}
                        </p>
                      </div>

                      <div className={styles.actions}>
                        {document.state === "ready" && (
                          <Button asChild variant="neutral-light" appearance="outline" size="md" className="min-h-11">
                            <a
                              href={`${document.download_url}#page=1`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLinkIcon size={14} />
                              <ButtonLabel>Open private PDF</ButtonLabel>
                            </a>
                          </Button>
                        )}
                        {["failed", "uploaded", "processing"].includes(document.state) && (
                          <Button
                            type="button"
                            variant="neutral-light"
                            appearance="outline"
                            size="md"
                            className="min-h-11"
                            loading={pendingAction === `retry:${document.id}`}
                            disabled={busy || document.attempts >= 3}
                            onClick={() => {
                              setNoticeStep("step2");
                              void run(async ({ signal, commit }) => {
                                await processPrivateDocument(policy.id, document.id, signal);
                                const result = await loadPrivatePolicy(policy.id, signal);
                                commit(() => replace(result));
                              }, `retry:${document.id}`);
                            }}
                          >
                            <RefreshIcon size={14} />
                            <ButtonLabel>Retry processing</ButtonLabel>
                          </Button>
                        )}
                        {confirmRemoveDocId === document.id ? (
                          <>
                            <Button
                              type="button"
                              variant="danger"
                              appearance="solid"
                              size="md"
                              className="min-h-11"
                              loading={pendingAction === `remove:${document.id}`}
                              disabled={busy}
                              onClick={() => {
                                setNoticeStep("step2");
                                void run(async ({ signal, commit }) => {
                                  await privateRequest(
                                    `customer-policies/${policy.id}/documents/${document.id}`,
                                    undefined,
                                    signal,
                                    "DELETE"
                                  );
                                  const result = await loadPrivatePolicy(policy.id, signal);
                                  commit(() => {
                                    const uploadScope = uploadKeyByDoc.current.get(document.id);
                                    if (uploadScope) {
                                      keys.current.delete(uploadScope);
                                      uploadKeyByDoc.current.delete(document.id);
                                    }
                                    for (const scope of [...keys.current.keys()]) {
                                      if (scope.startsWith(`upload:${policy.id}:${document.kind}:${document.filename}:`)) {
                                        keys.current.delete(scope);
                                      }
                                    }
                                    setConfirmRemoveDocId(null);
                                    replace(result);
                                  });
                                }, `remove:${document.id}`);
                              }}
                            >
                              <TrashIcon size={14} />
                              <ButtonLabel>Confirm remove</ButtonLabel>
                            </Button>
                            <Button
                              type="button"
                              variant="neutral-light"
                              appearance="ghost"
                              size="md"
                              className="min-h-11"
                              disabled={busy}
                              onClick={() => setConfirmRemoveDocId(null)}
                            >
                              <ButtonLabel>Cancel</ButtonLabel>
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="danger"
                            appearance="ghost"
                            size="md"
                            className="min-h-11"
                            disabled={busy}
                            onClick={() => setConfirmRemoveDocId(document.id)}
                          >
                            <TrashIcon size={14} />
                            <ButtonLabel>Remove file</ButtonLabel>
                          </Button>
                        )}
                      </div>
                      {confirmRemoveDocId === document.id && (
                        <p className="w-full text-body-xs text-error-strong">
                          Removing this file erases its stored copy and starts a new policy revision{policy.review?.state === "approved" ? ", resetting active review approval" : ""}.
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {(!hasWording || !hasSchedule) && (
                <div className="mt-4">
                  <InlineAlert variant="warning" appearance="soft" role="status">
                    <InlineAlertIcon>
                      <AlertIcon size={17} />
                    </InlineAlertIcon>
                    <InlineAlertContent>
                      <InlineAlertDescription className="line-clamp-none">
                        {hasWording
                          ? "Next, upload your personal policy schedule to check member dates and selected benefits."
                          : "Next, upload a searchable copy of the policy wording so Assurely can read the clauses."}
                      </InlineAlertDescription>
                    </InlineAlertContent>
                  </InlineAlert>
                </div>
              )}
              {noticeStep === "step2" && noticeAlert}
            </div>

            {/* Step 3: Covered family member */}
            <div className={styles.subPanel}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className={`${styles.verifiedChip} shrink-0 whitespace-nowrap`}>Step 3</span>
                  <h3 className="text-body-md font-semibold text-strongest">
                    Covered family member
                  </h3>
                </div>
                {policy.members.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {policy.members.map((member) => (
                      <Badge
                        key={member.id}
                        variant="success"
                        appearance="soft"
                        size="sm"
                        shape="pill"
                        leading={<HeartPulseIcon size={13} />}
                      >
                        {member.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  setNoticeStep("step3");
                  void run(async ({ signal, commit }) => {
                    const trimmedMember = memberName.trim();
                    await privateRequest(
                      `customer-policies/${policy.id}/members`,
                      {
                        request_key: key(
                          `member:${policy.id}:${trimmedMember}:${memberStart}:${JSON.stringify(
                            medical
                          )}`
                        ),
                        name: trimmedMember,
                        coverage_start: memberStart || null,
                        disclosures: medical.items,
                        disclosures_complete: medical.complete,
                      },
                      signal
                    );
                    const result = await loadPrivatePolicy(policy.id, signal);
                    commit(() => {
                      replace(result);
                      setMemberName("");
                      setMemberStart("");
                      setMedical({ items: [], complete: false });
                    });
                  }, "add-member");
                }}
              >
                <FieldGroup>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field size="md">
                      <FieldLabel htmlFor="private-member-name">Member name</FieldLabel>
                      <Input
                        id="private-member-name"
                        disabled={busy}
                        required
                        maxLength={80}
                        placeholder="e.g., Priya Sharma"
                        value={memberName}
                        onChange={(event) => setMemberName(event.target.value)}
                      />
                    </Field>
                    <Field size="md">
                      <FieldLabel htmlFor="private-member-start">
                        Member coverage start date (optional)
                      </FieldLabel>
                      <Input
                        id="private-member-start"
                        disabled={busy}
                        type="date"
                        value={memberStart}
                        onChange={(event) => setMemberStart(event.target.value)}
                      />
                      <FieldDescription>
                        This helps check waiting periods. Leave it empty if you need to confirm it from the schedule.
                      </FieldDescription>
                    </Field>
                  </div>

                  <fieldset disabled={busy}>
                    {policy.product_kind !== "life" && <MedicalDisclosures
                      id="private-member-medical"
                      value={medical}
                      onChange={setMedical}
                    />}
                  </fieldset>

                  <div>
                    <Button
                      type="submit"
                      variant="neutral-light"
                      appearance="outline"
                      size="md"
                      className="min-h-11"
                      loading={pendingAction === "add-member"}
                      disabled={busy}
                    >
                      <RiAddLine />
                      <ButtonLabel>Add covered member</ButtonLabel>
                    </Button>
                    {policy.review?.state === "approved" && (
                      <p className="mt-2 text-body-xs text-body">
                        Adding a member starts a new policy revision and resets the current review approval.
                      </p>
                    )}
                  </div>
                </FieldGroup>
              </form>

              <p className="mt-3 text-body-xs text-placeholder">
                {policy.members.map((member) => member.name).join(", ") ||
                  "Add a member before asking a personal policy question."}
              </p>
              {noticeStep === "step3" && noticeAlert}
            </div>

            {/* Step 4: Ask personal policy question (only once a searchable document is ready and a member exists) */}
            {policy.members.length > 0 && hasReadyDocument && (
              <PrivatePolicyConversation
                key={policy.id}
                policy={policy}
                policies={policies}
              />
            )}
            {policy.members.length > 0 && !hasReadyDocument && (
              <InlineAlert variant="info" appearance="soft" role="status">
                <InlineAlertIcon>
                  <AlertIcon size={17} />
                </InlineAlertIcon>
                <InlineAlertContent>
                  <InlineAlertDescription className="line-clamp-none">
                    Upload and process at least one searchable policy PDF above before asking personal policy questions.
                  </InlineAlertDescription>
                </InlineAlertContent>
              </InlineAlert>
            )}

            <Separator />

            <Accordion type="single" collapsible appearance="outline-rounded">
              <AccordionItem value="delete-policy">
                <AccordionTrigger>
                  <span className="text-error-strong">Delete this private policy</span>
                </AccordionTrigger>
                <AccordionContent>
                  <p className="text-body-xs text-body">
                    This removes private files, member details and conversation content. Audit identifiers remain.
                  </p>
                  <div>
                    <Button
                      type="button"
                      variant="danger"
                      appearance="outline"
                      size="md"
                      className="min-h-11"
                      loading={pendingAction === "delete-policy"}
                      disabled={busy}
                      onClick={() => {
                        setNoticeStep("delete");
                        void run(async ({ signal, commit }) => {
                          await privateRequest(
                            `customer-policies/${policy.id}`,
                            undefined,
                            signal,
                            "DELETE"
                          );
                          commit(() => {
                            const createScope = createKeyByPolicy.current.get(policy.id);
                            if (createScope) {
                              keys.current.delete(createScope);
                              createKeyByPolicy.current.delete(policy.id);
                            }
                            for (const doc of policy.documents) {
                              const uploadScope = uploadKeyByDoc.current.get(doc.id);
                              if (uploadScope) {
                                keys.current.delete(uploadScope);
                                uploadKeyByDoc.current.delete(doc.id);
                              }
                            }
                            for (const scope of [...keys.current.keys()]) {
                              if (
                                scope.startsWith(`upload:${policy.id}:`) ||
                                scope.startsWith(`member:${policy.id}:`)
                              ) {
                                keys.current.delete(scope);
                              }
                            }
                            setConfirmRemoveDocId(null);
                            setPolicies((previous) =>
                              previous.filter((item) => item.id !== policy.id)
                            );
                            setSelected("");
                          });
                        }, "delete-policy");
                      }}
                    >
                      <TrashIcon size={14} />
                      <ButtonLabel>Confirm deletion of this policy</ButtonLabel>
                    </Button>
                  </div>
                  {noticeStep === "delete" && noticeAlert}
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>
        )}
      </div>

      {policy && noticeStep === null && noticeAlert}
    </section>
  );
}
