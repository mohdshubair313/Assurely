"use client";

import { useRef, useState } from "react";
import {
  RiAddLine,
  RiCheckLine,
  RiErrorWarningLine,
  RiExternalLinkLine,
  RiFileTextLine,
  RiFileUploadLine,
  RiFolderOpenLine,
  RiLockLine,
  RiRefreshLine,
  RiShieldCheckLine,
  RiUploadCloud2Line,
  RiUserHeartLine,
} from "@create-ui/assets/icons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Checkbox } from "@/components/createui/checkbox";
import { FeaturedIcon } from "@/components/createui/featured-icon";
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
  const [employer, setEmployer] = useState(false);
  const [kind, setKind] = useState("wording");
  const [file, setFile] = useState<File | null>(null);
  const [memberName, setMemberName] = useState("");
  const [memberStart, setMemberStart] = useState("");
  const [medical, setMedical] = useState<MedicalInput>({ items: [], complete: false });
  const [processing, setProcessing] = useState(false);
  const keys = useRef(new Map<string, string>());
  const { run, busy, notice } = useCaseTask(`private-policy:${selected}`);
  const policy = policies.find((item) => item.id === selected) ?? null;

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
    setProcessing(false);
    setMedical({ items: [], complete: false });
  };

  const hasReadyDocument = Boolean(
    policy?.documents.some((document) => document.state === "ready")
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

  const steps = [
    { label: "Policy & privacy", done: Boolean(policy) },
    { label: "Upload PDFs", done: hasReadyDocument },
    { label: "Covered members", done: hasMembers },
    { label: "Ask questions", done: false },
  ];

  const activeStepIndex = !policy
    ? 0
    : !hasReadyDocument
    ? 1
    : !hasMembers
    ? 2
    : 3;

  return (
    <section className={styles.panel} aria-labelledby="private-policy-heading">
      <div className="flex flex-col gap-4 border-b border-light pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <FeaturedIcon variant="primary" appearance="soft" size="md" shape="rounded">
            <RiFileUploadLine />
          </FeaturedIcon>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="primary" appearance="soft" size="sm" shape="pill" leading={<RiLockLine />}>
                Private to your account
              </Badge>
            </div>
            <h2 id="private-policy-heading" className="mt-1.5">
              Understand your own policy
            </h2>
            <p className="text-body-sm text-placeholder">
              Your wording, schedule and optional CIS stay private to your account. Extracted terms require independent review before policy-specific answers.
            </p>
          </div>
        </div>
      </div>

      {/* Guided 4-step progress path */}
      <ol
        aria-label="Private policy workflow steps"
        className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
      >
        {steps.map((step, index) => {
          const isCurrent = index === activeStepIndex;
          const isDone = step.done && index !== activeStepIndex;
          return (
            <li
              key={step.label}
              className={cn(
                "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-body-xs transition-colors",
                isCurrent
                  ? "border-primary-base bg-primary-weakest text-strongest font-semibold"
                  : isDone
                  ? "border-success-weak bg-success-weakest text-strongest"
                  : "border-light bg-weakest text-placeholder"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full text-ui-control-xs font-semibold",
                  isCurrent
                    ? "bg-primary-base text-white"
                    : isDone
                    ? "bg-success-base text-white"
                    : "bg-weak text-body"
                )}
              >
                {isDone ? <RiCheckLine className="size-3.5" /> : index + 1}
              </span>
              <span className="truncate">{step.label}</span>
            </li>
          );
        })}
      </ol>

      <div className="mt-5 flex flex-col gap-5">
        <Accordion type="single" collapsible appearance="outline-rounded">
          <AccordionItem value="retention-details">
            <AccordionTrigger icon={<RiShieldCheckLine />}>
              <span>Privacy and document retention</span>
            </AccordionTrigger>
            <AccordionContent>
              <p className="text-body-xs text-body leading-relaxed">
                Allow health-cover processing and private storage for this case. Files are not added to shared policy knowledge or sent to a voice provider. Withdrawing processing permission blocks further access; delete a private policy to erase its files, member details and conversation content. Minimal audit identifiers remain. Purpose version: private-documents-2026-12-02.
              </p>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        {/* Step 1: Create or select policy */}
        <div className={styles.subPanel}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="primary" appearance="soft" size="sm" shape="pill">
                Step 1
              </Badge>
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

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(async ({ signal, commit }) => {
                if (!consented) {
                  throw new Error("Read and accept private-document processing first.");
                }
                await updateConsent("process_comparison", "grant", { signal });
                const result = await createPrivatePolicy(
                  name.trim(),
                  employer,
                  key(`create:${name}:${employer}`),
                  signal
                );
                commit(() => {
                  replace(result);
                  selectPolicy(result.id);
                  setName("");
                });
              });
            }}
          >
            <FieldGroup>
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

              <div className="flex flex-col gap-3 rounded-xl border border-light bg-static p-3.5">
                <Field orientation="horizontal" className="items-start whitespace-normal">
                  <Checkbox
                    id="private-employer"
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
                  loading={busy}
                  disabled={!ready}
                  type="submit"
                >
                  <RiAddLine />
                  <ButtonLabel>Create private policy</ButtonLabel>
                </Button>
                <Button
                  variant="neutral-light"
                  appearance="outline"
                  size="md"
                  disabled={busy || !ready}
                  type="button"
                  onClick={() =>
                    void run(async ({ signal, commit }) => {
                      const result = await loadPrivatePolicies(signal);
                      commit(() => setPolicies(result));
                    })
                  }
                >
                  <RiFolderOpenLine />
                  <ButtonLabel>Load my policies</ButtonLabel>
                </Button>
              </div>
            </FieldGroup>
          </form>

          {policies.length > 0 && (
            <div className="mt-4 border-t border-light pt-4">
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
            <div className="flex flex-col gap-2 rounded-2xl border border-primary-base/30 bg-primary-weakest p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge variant={hasReadyDocument ? "success" : "info"} size="md" />
                  <h3 className="text-heading-h5 font-semibold text-strongest">
                    {policy.name}
                  </h3>
                </div>
                <p className="mt-1 text-body-xs text-body">
                  Policy revision {policy.revision}. Source review:{" "}
                  {policy.review?.state ?? "Not requested"}.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="neutral" appearance="outline" size="sm" shape="pill">
                  {policy.documents.length} document{policy.documents.length === 1 ? "" : "s"}
                </Badge>
                <Badge variant="neutral" appearance="outline" size="sm" shape="pill">
                  {policy.members.length} member{policy.members.length === 1 ? "" : "s"}
                </Badge>
              </div>
            </div>

            {/* Step 2: Upload policy PDFs */}
            <div className={styles.subPanel}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="primary" appearance="soft" size="sm" shape="pill">
                    Step 2
                  </Badge>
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
                  void run(async ({ signal, commit }) => {
                    if (!file) throw new Error("Choose a PDF first.");
                    const document = await uploadPrivateDocument(
                      policy.id,
                      kind,
                      file,
                      key(
                        `upload:${policy.id}:${kind}:${file.name}:${file.size}:${file.lastModified}`
                      ),
                      signal
                    );
                    commit(() => setProcessing(true));
                    try {
                      await processPrivateDocument(policy.id, document.id, signal);
                    } finally {
                      commit(() => setProcessing(false));
                    }
                    const result = await loadPrivatePolicy(policy.id, signal);
                    commit(() => {
                      replace(result);
                      setFile(null);
                    });
                  });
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

                    <Field size="md">
                      <FieldLabel htmlFor="private-policy-file">Choose a policy PDF</FieldLabel>
                      <Input
                        id="private-policy-file"
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                      />
                      <FieldDescription>
                        Searchable PDF, up to 4 MiB and 100 pages. Upload wording for the policy rules and your personal schedule for cover amounts, members and dates. CIS is optional.
                      </FieldDescription>
                    </Field>
                  </div>

                  {file && (
                    <div className="flex items-center gap-2 rounded-xl border border-light bg-static px-3 py-2 text-body-xs text-strongest">
                      <RiFileTextLine className="size-4 shrink-0 text-primary-base" aria-hidden="true" />
                      <span className="truncate font-medium">{file.name}</span>
                      <span className="ml-auto font-numeric text-placeholder">
                        {Math.max(1, Math.round(file.size / 1024))} KB
                      </span>
                    </div>
                  )}

                  <div>
                    <Button
                      type="submit"
                      variant="primary"
                      appearance="solid"
                      size="md"
                      loading={busy}
                      disabled={!file}
                    >
                      <RiUploadCloud2Line />
                      <ButtonLabel>
                        {processing ? "Processing PDF" : "Upload and process PDF"}
                      </ButtonLabel>
                    </Button>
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
                      className="flex flex-col gap-2 rounded-xl border border-light bg-static p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <RiFileTextLine className="size-4 shrink-0 text-primary-base" aria-hidden="true" />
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
                            {document.state}
                          </Badge>
                        </div>
                        <p className="mt-1 text-body-xs text-placeholder">
                          {document.kind} · {document.pages} pages. {document.next_action}
                        </p>
                      </div>

                      <div className={styles.actions}>
                        {document.state === "ready" && (
                          <Button asChild variant="neutral-light" appearance="outline" size="sm">
                            <a
                              href={`${document.download_url}#page=1`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <RiExternalLinkLine />
                              <ButtonLabel>Open private PDF</ButtonLabel>
                            </a>
                          </Button>
                        )}
                        {["failed", "uploaded", "processing"].includes(document.state) && (
                          <Button
                            type="button"
                            variant="neutral-light"
                            appearance="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              void run(async ({ signal, commit }) => {
                                await processPrivateDocument(policy.id, document.id, signal);
                                const result = await loadPrivatePolicy(policy.id, signal);
                                commit(() => replace(result));
                              })
                            }
                          >
                            <RiRefreshLine />
                            <ButtonLabel>Retry processing</ButtonLabel>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="danger"
                          appearance="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void run(async ({ signal, commit }) => {
                              await privateRequest(
                                `customer-policies/${policy.id}/documents/${document.id}`,
                                undefined,
                                signal,
                                "DELETE"
                              );
                              const result = await loadPrivatePolicy(policy.id, signal);
                              commit(() => replace(result));
                            })
                          }
                        >
                          <ButtonLabel>Remove file</ButtonLabel>
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {(!hasWording || !hasSchedule) && (
                <div className="mt-4">
                  <InlineAlert variant="warning" appearance="soft" role="status">
                    <InlineAlertIcon>
                      <RiErrorWarningLine />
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
            </div>

            {/* Step 3: Covered family member */}
            <div className={styles.subPanel}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="primary" appearance="soft" size="sm" shape="pill">
                    Step 3
                  </Badge>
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
                        leading={<RiUserHeartLine />}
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
                  void run(async ({ signal, commit }) => {
                    await privateRequest(
                      `customer-policies/${policy.id}/members`,
                      {
                        request_key: key(
                          `member:${policy.id}:${memberName}:${memberStart}:${JSON.stringify(
                            medical
                          )}`
                        ),
                        name: memberName,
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
                  });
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
                    <MedicalDisclosures
                      id="private-member-medical"
                      value={medical}
                      onChange={setMedical}
                    />
                  </fieldset>

                  <div>
                    <Button
                      type="submit"
                      variant="neutral-light"
                      appearance="outline"
                      size="md"
                      disabled={busy}
                    >
                      <RiAddLine />
                      <ButtonLabel>Add covered member</ButtonLabel>
                    </Button>
                  </div>
                </FieldGroup>
              </form>

              <p className="mt-3 text-body-xs text-placeholder">
                {policy.members.map((member) => member.name).join(", ") ||
                  "Add a member before asking a personal policy question."}
              </p>
            </div>

            {/* Step 4: Ask personal policy question */}
            {policy.members.length > 0 && (
              <PrivatePolicyConversation
                key={policy.id}
                policy={policy}
                policies={policies}
              />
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
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void run(async ({ signal, commit }) => {
                          await privateRequest(
                            `customer-policies/${policy.id}`,
                            undefined,
                            signal,
                            "DELETE"
                          );
                          commit(() => {
                            setPolicies((previous) =>
                              previous.filter((item) => item.id !== policy.id)
                            );
                            setSelected("");
                          });
                        })
                      }
                    >
                      <ButtonLabel>Confirm deletion of this policy</ButtonLabel>
                    </Button>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>
        )}
      </div>

      {notice && (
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
      )}
    </section>
  );
}
