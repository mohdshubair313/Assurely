"use client";

import { useRef, useState } from "react";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Badge } from "@/components/createui/badge";
import { Field, FieldGroup, FieldLabel, FieldDescription } from "@/components/createui/field";
import { Input } from "@/components/createui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem } from "@/components/createui/select";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { useCaseTask } from "@/hooks/use-case-task";
import { usePrivateWorkspaceReady } from "@/hooks/use-private-workspace-ready";
import { updateConsent } from "@/lib/api-client";
import { createPrivatePolicy, loadPrivatePolicies, loadPrivatePolicy, processPrivateDocument,
  privateRequest, uploadPrivateDocument, type PrivatePolicy } from "@/lib/private-policy-api";
import styles from "@/app/(product)/workspace/workspace.module.css";
import PrivatePolicyConversation from "./PrivatePolicyConversation";
import MedicalDisclosures, { type MedicalInput } from "./MedicalDisclosures";

export function PolicyChoice({ label, value, choices, onChange, disabled = false }: {
  label: string; value: string; choices: { id: string; name: string }[];
  onChange: (value: string) => void; disabled?: boolean;
}) {
  return <Field size="md"><FieldLabel>{label}</FieldLabel>
    <Select aria-label={label} selectedKey={value || null} onSelectionChange={key => onChange(String(key ?? ""))} isDisabled={disabled}>
      <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup>
        {choices.map(choice => <SelectItem id={choice.id} key={choice.id}>{choice.name}</SelectItem>)}
      </SelectGroup></SelectContent>
    </Select>
  </Field>;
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
  const policy = policies.find(item => item.id === selected) ?? null;
  const key = (scope: string) => {
    if (!keys.current.has(scope)) keys.current.set(scope, crypto.randomUUID());
    return keys.current.get(scope)!;
  };
  const replace = (value: PrivatePolicy) => setPolicies(previous => [...previous.filter(item => item.id !== value.id), value]);
  const selectPolicy = (value: string) => {
    setSelected(value); setFile(null); setMemberName(""); setMemberStart(""); setProcessing(false);
    setMedical({ items: [], complete: false });
  };
  return <section className={styles.panel} aria-labelledby="private-policy-heading">
    <h2 id="private-policy-heading">Understand your own policy</h2>
    <p>Start with your documents. Then add a covered member and ask a question about their cover.</p>
    <ol className={styles.steps} aria-label="Your policy journey">
      <li aria-current={!policy ? "step" : undefined}><strong>01 · Create a policy</strong><span>A name helps you recognise it later.</span></li>
      <li aria-current={policy && !policy.documents.some(document => document.state === "ready") ? "step" : undefined}><strong>02 · Add documents</strong><span>Wording explains rules; your schedule records your cover.</span></li>
      <li aria-current={policy?.documents.some(document => document.state === "ready") ? "step" : undefined}><strong>03 · Ask about your cover</strong><span>Choose a member and tell us what you need.</span></li>
    </ol>
    <details><summary>Privacy and document retention</summary><p>Allow health-cover processing and private storage for this case. Files are not added to shared policy knowledge or sent to a voice provider. Withdrawing processing permission blocks further access; delete a private policy to erase its files, member details and conversation content. Minimal audit identifiers remain. Purpose version: private-documents-2026-12-02.</p></details>
    <details open={!policy} className={styles.setup}><summary>{policy ? "Add another policy" : "Start with a policy name"}</summary>
    <form onSubmit={event => { event.preventDefault(); void run(async ({ signal, commit }) => {
      if (!consented) throw new Error("Read and accept private-document processing first.");
      await updateConsent("process_comparison", "grant", { signal });
      const result = await createPrivatePolicy(name.trim(), employer, key(`create:${name}:${employer}`), signal);
      commit(() => { replace(result); selectPolicy(result.id); setName(""); });
    }); }}><FieldGroup>
      <Field size="md"><FieldLabel htmlFor="private-policy-name">Name this policy</FieldLabel><Input id="private-policy-name" placeholder="For example, My family health cover" disabled={!ready || busy} required maxLength={100} value={name} onChange={event => setName(event.target.value)} /><FieldDescription>Use any label you recognise. This is not your policy number.</FieldDescription></Field>
      <Field><FieldLabel htmlFor="private-employer"><input id="private-employer" type="checkbox" checked={employer} onChange={event => setEmployer(event.target.checked)} /> This is employer-provided cover</FieldLabel></Field>
      <Field><FieldLabel htmlFor="private-consent"><input id="private-consent" type="checkbox" required checked={consented} onChange={event => setConsented(event.target.checked)} /> I allow processing and private storage of these policy documents</FieldLabel></Field>
      <div className={styles.actions}><Button variant="primary" appearance="solid" size="md" loading={busy} disabled={!ready} type="submit"><ButtonLabel>Create private policy</ButtonLabel></Button>
        <Button variant="neutral-light" appearance="outline" size="md" disabled={busy || !ready} type="button" onClick={() => void run(async ({ signal, commit }) => {
          const result = await loadPrivatePolicies(signal); commit(() => setPolicies(result));
        })}><ButtonLabel>Load my policies</ButtonLabel></Button></div>
    </FieldGroup></form></details>
    {policy && <Button variant="neutral-light" appearance="ghost" size="sm" disabled={busy || !ready} onClick={() => void run(async ({ signal, commit }) => {
      const result = await loadPrivatePolicies(signal); commit(() => setPolicies(result));
    })}><ButtonLabel>Refresh my policy list</ButtonLabel></Button>}
    {policies.length > 0 && <PolicyChoice label="Selected private policy" value={selected} choices={policies} onChange={selectPolicy} disabled={busy} />}
    {policy && <div key={policy.id}>
      <h3 className={styles.sectionHeading}>{policy.name}</h3><p>Source review: {policy.review?.state ?? "Not requested"}. Extracted terms need independent review before policy-specific answers.</p>
      <details open={policy.documents.length === 0}><summary>Add policy documents</summary>
      <form onSubmit={event => { event.preventDefault(); void run(async ({ signal, commit }) => {
        if (!file) throw new Error("Choose a PDF first.");
        const document = await uploadPrivateDocument(policy.id, kind, file, key(`upload:${policy.id}:${kind}:${file.name}:${file.size}:${file.lastModified}`), signal);
        commit(() => setProcessing(true));
        try { await processPrivateDocument(policy.id, document.id, signal); }
        finally { commit(() => setProcessing(false)); }
        const result = await loadPrivatePolicy(policy.id, signal); commit(() => { replace(result); setFile(null); });
      }); }}><FieldGroup>
        <PolicyChoice label="Document type" value={kind} choices={[
          { id: "wording", name: "Policy wording" }, { id: "schedule", name: "Personal schedule" },
          { id: "cis", name: "Customer Information Sheet (optional)" }, { id: "endorsement", name: "Endorsement" },
          { id: "employer", name: "Employer benefit document" }, { id: "claim_history", name: "Claim history" },
        ]} onChange={setKind} disabled={busy} />
        <Field size="md"><FieldLabel htmlFor="private-policy-file">Choose a policy PDF</FieldLabel><Input id="private-policy-file" type="file" accept="application/pdf,.pdf" onChange={event => setFile(event.target.files?.[0] ?? null)} />
          <FieldDescription>Searchable PDF, up to 4 MiB and 100 pages. Upload wording for the policy rules and your personal schedule for cover amounts, members and dates. CIS is optional.</FieldDescription></Field>
        <Button type="submit" variant="primary" appearance="solid" size="md" loading={busy} disabled={!file}><ButtonLabel>{processing ? "Processing PDF" : "Upload and process PDF"}</ButtonLabel></Button>
      </FieldGroup></form></details>
      <ul aria-label="Private policy documents">{policy.documents.map(document => <li key={document.id} className={styles.claim}>
        <strong>{document.filename}</strong> <Badge variant={document.state === "ready" ? "info" : "warning"} appearance="soft" size="sm">{document.state}</Badge>
        <p>{document.kind} · {document.pages} pages. {document.next_action}</p>
        <div className={styles.actions}>{document.state === "ready" && <a href={`${document.download_url}#page=1`} target="_blank" rel="noopener noreferrer">Open private PDF</a>}
          {["failed", "uploaded", "processing"].includes(document.state) && <Button type="button" variant="neutral-light" appearance="outline" size="sm" disabled={busy} onClick={() => void run(async ({ signal, commit }) => {
            await processPrivateDocument(policy.id, document.id, signal); const result = await loadPrivatePolicy(policy.id, signal); commit(() => replace(result));
          })}><ButtonLabel>Retry processing</ButtonLabel></Button>}
          <Button type="button" variant="danger" appearance="ghost" size="sm" disabled={busy} onClick={() => void run(async ({ signal, commit }) => {
            await privateRequest(`customer-policies/${policy.id}/documents/${document.id}`, undefined, signal, "DELETE");
            const result = await loadPrivatePolicy(policy.id, signal); commit(() => replace(result));
          })}><ButtonLabel>Remove file</ButtonLabel></Button></div>
      </li>)}</ul>
      {!policy.documents.some(document => document.kind === "schedule" && document.state === "ready") && <p role="status">Next: upload your personal policy schedule so member dates and selected benefits can be checked.</p>}
      <details open={policy.members.length === 0}><summary>{policy.members.length ? "Add another covered member" : "Add the person this question is about"}</summary>
      <p>Member details help check dates and conditions for the right person. Only enter what the policy needs.</p>
      <form onSubmit={event => { event.preventDefault(); void run(async ({ signal, commit }) => {
        await privateRequest(`customer-policies/${policy.id}/members`, { request_key: key(`member:${policy.id}:${memberName}:${memberStart}:${JSON.stringify(medical)}`), name: memberName,
          coverage_start: memberStart || null, disclosures: medical.items, disclosures_complete: medical.complete }, signal);
        const result = await loadPrivatePolicy(policy.id, signal); commit(() => { replace(result); setMemberName(""); setMemberStart(""); setMedical({ items: [], complete: false }); });
      }); }}><h3>Covered family member</h3><FieldGroup>
        <Field size="md"><FieldLabel htmlFor="private-member-name">Member name</FieldLabel><Input id="private-member-name" disabled={busy} required maxLength={80} value={memberName} onChange={event => setMemberName(event.target.value)} /></Field>
        <Field size="md"><FieldLabel htmlFor="private-member-start">Member coverage start date (optional)</FieldLabel><Input id="private-member-start" disabled={busy} type="date" value={memberStart} onChange={event => setMemberStart(event.target.value)} /><FieldDescription>This helps check waiting periods. Leave it empty if you need to confirm it from the schedule.</FieldDescription></Field>
        <fieldset disabled={busy}><MedicalDisclosures id="private-member-medical" value={medical} onChange={setMedical} /></fieldset>
        <Button type="submit" variant="neutral-light" appearance="outline" size="md" disabled={busy}><ButtonLabel>Add covered member</ButtonLabel></Button>
      </FieldGroup></form></details>
      <p>{policy.members.map(member => member.name).join(", ") || "Add a member before asking a personal policy question."}</p>
      {policy.members.length > 0 && <PrivatePolicyConversation key={policy.id} policy={policy} policies={policies} />}
      <details><summary>Delete this private policy</summary><p>This removes private files, member details and conversation content. Audit identifiers remain.</p><Button type="button" variant="danger" appearance="outline" size="sm" disabled={busy} onClick={() => void run(async ({ signal, commit }) => {
        await privateRequest(`customer-policies/${policy.id}`, undefined, signal, "DELETE"); commit(() => { setPolicies(previous => previous.filter(item => item.id !== policy.id)); setSelected(""); });
      })}><ButtonLabel>Confirm deletion of this policy</ButtonLabel></Button></details>
    </div>}
    {notice && <InlineAlert variant={notice.failed ? "danger" : "info"} appearance="soft" role={notice.failed ? "alert" : "status"}><InlineAlertContent><InlineAlertDescription className="line-clamp-none">{notice.text}</InlineAlertDescription></InlineAlertContent></InlineAlert>}
  </section>;
}
