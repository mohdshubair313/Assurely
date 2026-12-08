"use client";

import { useRef, useState } from "react";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/createui/field";
import { Input } from "@/components/createui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem } from "@/components/createui/select";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { askPrivateQuestion, privateAnswer, privateRequest, refreshPrivateAnswer, type PrivateAnswer, type PrivatePolicy } from "@/lib/private-policy-api";
import { object } from "@/lib/api-contracts";
import { useCaseTask } from "@/hooks/use-case-task";
import { usePrivateWorkspaceReady } from "@/hooks/use-private-workspace-ready";
import styles from "@/app/(product)/workspace/workspace.module.css";
import PrivatePolicyInputs from "./PrivatePolicyInputs";
import { missingPolicyInputs } from "@/lib/private-policy-inputs";
import PrivatePolicyEvidence from "./PrivatePolicyEvidence";

export default function PrivatePolicyConversation({ policy, policies }: { policy: PrivatePolicy; policies: PrivatePolicy[] }) {
  const ready = usePrivateWorkspaceReady();
  const [member, setMember] = useState(policy.members[0]?.id ?? "");
  const [question, setQuestion] = useState("");
  const [benefit, setBenefit] = useState("");
  const [condition, setCondition] = useState("");
  const [asOf, setAsOf] = useState("");
  const [answers, setAnswers] = useState<PrivateAnswer[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const keys = useRef(new Map<string, string>());
  const { run, busy, notice } = useCaseTask(`private-conversation:${policy.id}:${member}`);
  const key = (scope: string) => {
    if (!keys.current.has(scope)) keys.current.set(scope, crypto.randomUUID());
    return keys.current.get(scope)!;
  };
  const save = (answer: PrivateAnswer) => setAnswers(previous => [...previous.filter(item => item.turn_id !== answer.turn_id), answer]);
  const context = { ...(benefit.trim() ? { benefit: benefit.trim() } : {}), ...(condition.trim() ? { condition: condition.trim() } : {}), ...(asOf ? { as_of: asOf } : {}) };
  return <section aria-labelledby="private-conversation-heading">
    <h3 id="private-conversation-heading">Ask about this policy</h3>
    <Field size="md"><FieldLabel>Selected family member</FieldLabel>
      <Select aria-label="Selected family member" selectedKey={member || null} onSelectionChange={value => {
        setMember(String(value ?? "")); setAnswers([]); setValues({}); setQuestion("");
        setBenefit(""); setCondition(""); setAsOf("");
      }} isDisabled={busy}>
        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup>{policy.members.map(item => <SelectItem key={item.id} id={item.id}>{item.name}</SelectItem>)}</SelectGroup></SelectContent>
      </Select>
    </Field>
    <form onSubmit={event => { event.preventDefault(); void run(async ({ signal, commit }) => {
      const result = await askPrivateQuestion(policy.id, member, { request_key: key(`ask:${member}:${question}:${JSON.stringify(context)}`), question, inputs: context }, signal);
      commit(() => { save(result); setQuestion(""); });
    }); }}><FieldGroup><Field size="md"><FieldLabel htmlFor="private-question">Your policy question</FieldLabel>
      <Input id="private-question" required maxLength={4000} value={question} onChange={event => setQuestion(event.target.value)} placeholder="When does my waiting period end?" /></Field>
      <details><summary>Specific benefit, condition or calculation date (optional)</summary><FieldGroup>
        <Field size="md"><FieldLabel htmlFor="private-benefit">Benefit to check</FieldLabel><Input id="private-benefit" maxLength={100} value={benefit} onChange={event => setBenefit(event.target.value)} placeholder="PED, maternity or another named benefit" /></Field>
        <Field size="md"><FieldLabel htmlFor="private-condition">Condition or treatment to check</FieldLabel><Input id="private-condition" maxLength={100} value={condition} onChange={event => setCondition(event.target.value)} /></Field>
        <Field size="md"><FieldLabel htmlFor="private-as-of">Calculate as of</FieldLabel><Input id="private-as-of" type="date" value={asOf} onChange={event => setAsOf(event.target.value)} /></Field>
      </FieldGroup></details>
      <div className={styles.actions}><Button type="submit" variant="primary" appearance="solid" size="md" loading={busy} disabled={!member || !ready}><ButtonLabel>Ask about selected policy</ButtonLabel></Button>
        <Button type="button" variant="neutral-light" appearance="outline" size="sm" disabled={busy || !ready} onClick={() => void run(async ({ signal, commit }) => {
          const data = object(await privateRequest(`customer-policies/${policy.id}/questions`, undefined, signal));
          if (!Array.isArray(data.answers)) throw new Error("Conversation could not be loaded.");
          const result = data.answers.map(value => privateAnswer(value, policy.id)).filter(answer => answer.member_id === member); commit(() => setAnswers(result));
        })}><ButtonLabel>Load this conversation</ButtonLabel></Button>
        </div><details><summary>Developer preview</summary><p>This checks the text response for a simulated voice turn. It does not start an audio conversation.</p><Button type="button" variant="neutral-light" appearance="ghost" size="sm" disabled={busy || !member || !question.trim()} onClick={() => void run(async ({ signal, commit }) => {
          const result = await askPrivateQuestion(policy.id, member, { request_key: key(`simulation:${member}:${question}:${JSON.stringify(context)}`), question, inputs: context }, signal, true);
          commit(() => save(result));
        })}><ButtonLabel>Preview a simulated response</ButtonLabel></Button></details>
    </FieldGroup></form>
    <div role="log" aria-label="Private policy conversation" aria-live="polite">
      {answers.map(answer => <article key={answer.turn_id} className={styles.claim} data-testid="private-answer">
        <p>Member: {policy.members.find(item => item.id === answer.member_id)?.name ?? "Selected member"}</p>
        <p><strong>{answer.question}</strong></p>
        {answer.simulated && <p>Simulated local voice boundary. No audio, provider call or billing.</p>}
        <PrivatePolicyEvidence key={answer.display_until} answer={answer} />
        {answer.review_reference && <p>Review reference: {answer.review_reference}. No advisor connection or approval is implied.</p>}
        <PrivatePolicyInputs answer={answer} policy={policy} policies={policies} values={values} onChange={(key, value) => setValues(previous => ({ ...previous, [key]: value }))} />
        <div className={styles.actions}>{answer.missing_inputs.some(input => input.kind !== "documents") && <Button type="button" variant="primary" appearance="solid" size="md" disabled={busy} onClick={() => void run(async ({ signal, commit }) => {
          const inputs = missingPolicyInputs(answer, values, policy);
          const result = await askPrivateQuestion(policy.id, answer.member_id, { request_key: key(`follow:${answer.turn_id}:${JSON.stringify(inputs)}`), turn_id: answer.turn_id, question: answer.question, inputs }, signal);
          commit(() => save(result));
        })}><ButtonLabel>Continue this question</ButtonLabel></Button>}
          <Button type="button" variant="neutral-light" appearance="outline" size="sm" disabled={busy} onClick={() => void run(async ({ signal, commit }) => {
            const result = await refreshPrivateAnswer(policy.id, answer.turn_id, signal); commit(() => save(result));
          })}><ButtonLabel>Refresh this answer</ButtonLabel></Button></div>
      </article>)}
    </div>
    {notice && <InlineAlert variant={notice.failed ? "danger" : "info"} appearance="soft" role={notice.failed ? "alert" : "status"}><InlineAlertContent><InlineAlertDescription className="line-clamp-none">{notice.text}</InlineAlertDescription></InlineAlertContent></InlineAlert>}
  </section>;
}
