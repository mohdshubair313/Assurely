"use client";
import { useRef, useState } from "react";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/createui/field";
import { Input } from "@/components/createui/input";
import { privateRequest } from "@/lib/private-policy-api";
import { identifier, object, text } from "@/lib/api-contracts";
import { useCaseTask } from "@/hooks/use-case-task";
import { usePrivateWorkspaceReady } from "@/hooks/use-private-workspace-ready";

export default function PrivatePolicyReviewPanel() {
  const ready = usePrivateWorkspaceReady();
  const [queue, setQueue] = useState<{ id: string; state: string }[]>([]);
  const [review, setReview] = useState<Record<string, unknown> | null>(null);
  const [rules, setRules] = useState("");
  const [reason, setReason] = useState("");
  const [expiry, setExpiry] = useState("");
  const [matched, setMatched] = useState(false);
  const keys = useRef(new Map<string, string>());
  const { run, busy, notice, notify } = useCaseTask(`private-review:${String(review?.id ?? "queue")}`);
  return <section><h2>Private document evidence reviews</h2><p>Requires independent qualified-policy-reviewer authorization and an assigned review. The existing graph-report advisor workflow remains separate.</p>
    <Button variant="neutral-light" appearance="outline" size="md" disabled={busy || !ready} onClick={() => void run(async ({ signal, commit }) => {
      const data = object(await privateRequest("customer-policy-reviews", undefined, signal));
      if (!Array.isArray(data.reviews)) throw new Error("Review queue unavailable.");
      const result = data.reviews.map(value => { const item = object(value); return { id: identifier(item.id), state: text(item.state, 20) }; });
      commit(() => setQueue(result));
    })}><ButtonLabel>Load private evidence queue</ButtonLabel></Button>
    <ul>{queue.map(item => <li key={item.id}>{item.id} · {item.state} <Button variant="neutral-light" appearance="ghost" size="sm" disabled={busy} onClick={() => void run(async ({ signal, commit }) => {
      const result = object(await privateRequest(`customer-policy-reviews/${item.id}/claim`, {}, signal));
      commit(() => { setReview(result); setRules(JSON.stringify(result.proposed_rules)); setMatched(false); });
    })}><ButtonLabel>Claim and inspect evidence</ButtonLabel></Button></li>)}</ul>
    {review && <div><h3>{String(review.name)} · revision {String(review.revision)}</h3>
      <details><summary>Member-specific questions and missing details</summary><pre className="whitespace-pre-wrap break-words">{JSON.stringify({ members: review.members, questions: review.questions }, null, 2)}</pre></details>
      {Array.isArray(review.documents) && review.documents.map(value => { const document = object(value); return <p key={identifier(document.id)}><a target="_blank" rel="noopener noreferrer" href={`/api/backend/customer-policy-reviews/${identifier(review.id)}/documents/${identifier(document.id)}/file#page=1`}>{text(document.filename, 120)} · {text(document.kind, 20)}</a></p>; })}
      <FieldGroup><Field size="md"><FieldLabel htmlFor="private-reviewed-rules">Source-checked rules JSON</FieldLabel><Input id="private-reviewed-rules" disabled={busy} value={rules} onChange={event => setRules(event.target.value)} /></Field>
        <Field><FieldLabel htmlFor="private-review-match"><input id="private-review-match" type="checkbox" disabled={busy} checked={matched} onChange={event => setMatched(event.target.checked)} /> I checked product identity, wording version, schedule, selected members, CIS and applicable endorsements</FieldLabel></Field>
        <Field size="md"><FieldLabel htmlFor="private-review-reason">Private evidence review reason</FieldLabel><Input id="private-review-reason" disabled={busy} value={reason} onChange={event => setReason(event.target.value)} /></Field>
        <Field size="md"><FieldLabel htmlFor="private-review-expiry">Approval expiry</FieldLabel><Input id="private-review-expiry" disabled={busy} type="datetime-local" value={expiry} onChange={event => setExpiry(event.target.value)} /></Field>
        <div className="flex flex-wrap gap-3">{(["approve", "revoke"] as const).map(action => <Button key={action} variant={action === "approve" ? "primary" : "danger"} appearance="outline" size="md" disabled={busy || !reason.trim()} onClick={() => void run(async ({ signal, commit }) => {
          if (action === "approve" && !matched) throw new Error("Check document identity and applicability before approval.");
          const body = { revision: review.revision, action, reason,
            ...(action === "approve" ? { rules: { ...JSON.parse(rules), document_match_confirmed: matched }, expires_at: new Date(expiry).toISOString() } : {}) };
          const fingerprint = `${review.id}:${JSON.stringify(body)}`;
          if (!keys.current.has(fingerprint)) keys.current.set(fingerprint, crypto.randomUUID());
          const result = await privateRequest(`customer-policy-reviews/${identifier(review.id)}/decision`, { ...body, request_key: keys.current.get(fingerprint) }, signal);
          commit(() => { keys.current.delete(fingerprint); setReview({ ...review, state: object(result).state }); notify(`Review decision recorded: ${String(object(result).state)}.`); });
        })}><ButtonLabel>{action === "approve" ? "Approve checked policy facts" : "Revoke private evidence approval"}</ButtonLabel></Button>)}</div>
      </FieldGroup></div>}
    {notice && <p role={notice.failed ? "alert" : "status"}>{notice.text}</p>}
  </section>;
}
