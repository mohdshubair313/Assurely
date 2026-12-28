"use client";

import { useEffect, useRef, useState } from "react";
import { Button, ButtonLabel } from "@/components/createui/button";
import { privateRequest, type PrivateAnswer, type PrivatePolicy } from "@/lib/private-policy-api";
import { useCaseTask } from "@/hooks/use-case-task";

type LearningState = "pending" | "understood" | "explain_again" | "unsure" | "revisit";
type Item = { topic: string; label: string; state: LearningState; question: string };
type View = { revision: number; member_id: string; items: Item[] };
const labels: Record<LearningState, string> = {
  pending: "Not explored", understood: "Understood", explain_again: "Explain again",
  unsure: "Still unsure", revisit: "Revisit later",
};

function parseView(value: unknown, policy: PrivatePolicy, member: string): View {
  const data = value as Partial<View> | null;
  if (!data || data.revision !== policy.revision || data.member_id !== member ||
      !Array.isArray(data.items) || data.items.length > 12 || data.items.some(item =>
        !item || typeof item.topic !== "string" || item.topic.length > 40 ||
        typeof item.label !== "string" || item.label.length > 200 ||
        typeof item.question !== "string" || item.question.length > 4000 ||
        !Object.hasOwn(labels, item.state))) throw new Error("Refresh this policy before continuing your learning checklist.");
  return data as View;
}

const normalizeQuestion = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLowerCase();

export default function PrivatePolicyLearning({ policy, member, answers, onQuestion }: {
  policy: PrivatePolicy; member: string; answers: PrivateAnswer[]; onQuestion: (question: string) => void;
}) {
  const [view, setView] = useState<View | null>(null);
  const [loadError, setLoadError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const attempts = useRef(new Map<string, string>());
  const { run, busy, notice, pendingAction } = useCaseTask(`learning:${policy.id}:${policy.revision}:${member}`);
  useEffect(() => {
    const controller = new AbortController();
    privateRequest(`customer-policies/${policy.id}/learning?member_id=${encodeURIComponent(member)}`, undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) { setView(parseView(value, policy, member)); setLoadError(""); } })
      .catch(() => { if (!controller.signal.aborted) setLoadError("Your learning checklist could not be loaded. Your policy questions remain available."); });
    return () => controller.abort();
  }, [policy, member, refresh]);

  return <section className="my-6 rounded-xl border border-subtle p-4" aria-labelledby="policy-learning-heading">
    <h3 id="policy-learning-heading" className="font-semibold text-strongest">Understand your policy, one topic at a time</h3>
    <p className="my-2 text-sm text-subtle">Explore a question, read its reviewed explanation and source, then save how clear it feels. This checklist does not confirm coverage or claim eligibility.</p>
    <details>
    <summary className="my-3 inline-flex min-h-11 w-full cursor-pointer items-center rounded-lg p-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2">Explore topics and saved progress</summary>
    {loadError ? <p role="status" className="text-sm">{loadError}</p> : !view ? <p role="status">Loading your checklist…</p> :
      <ul className="space-y-4">{view.items.map(item => {
        const expectedQuestion = normalizeQuestion(item.question);
        const answer = [...answers].reverse().find(answer => normalizeQuestion(answer.question) === expectedQuestion &&
          answer.member_id === member && answer.status === "answered" && !answer.delivery_hold &&
          !answer.simulated && Date.parse(answer.display_until) > Date.now());
        const update = (action: LearningState) => void run(async ({ signal, commit }) => {
          const scope = `${item.topic}:${action}:${answer?.turn_id ?? ""}`;
          if (!attempts.current.has(scope)) attempts.current.set(scope, crypto.randomUUID());
          const result = await privateRequest(`customer-policies/${policy.id}/learning`, {
            request_key: attempts.current.get(scope), revision: policy.revision, member_id: member,
            topic: item.topic, action, ...(action === "understood" && answer ? { turn_id: answer.turn_id } : {}),
          }, signal);
          const next = parseView(result, policy, member);
          commit(() => { setView(next); attempts.current.delete(scope); if (action === "explain_again") onQuestion(item.question); });
        }, `learning:${item.topic}:${action}`);
        return <li key={item.topic} className="border-b border-subtle pb-3 last:border-0">
          <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{item.label}</span><span className="text-sm text-subtle">{labels[item.state]}</span></div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="md" className="min-h-11" variant="neutral-light" disabled={busy} onClick={() => onQuestion(item.question)}><ButtonLabel>Explore this question</ButtonLabel></Button>
            <Button type="button" size="md" className="min-h-11" variant="neutral-light" loading={pendingAction === `learning:${item.topic}:understood`} disabled={busy || !answer} onClick={() => update("understood")}><ButtonLabel>I understand</ButtonLabel></Button>
            <Button type="button" size="md" className="min-h-11" variant="neutral-light" loading={pendingAction === `learning:${item.topic}:explain_again`} disabled={busy} onClick={() => update("explain_again")}><ButtonLabel>Explain again</ButtonLabel></Button>
            <Button type="button" size="md" className="min-h-11" variant="neutral-light" loading={pendingAction === `learning:${item.topic}:unsure`} disabled={busy} onClick={() => update("unsure")}><ButtonLabel>Still unsure</ButtonLabel></Button>
            <Button type="button" size="md" className="min-h-11" variant="neutral-light" loading={pendingAction === `learning:${item.topic}:revisit`} disabled={busy} onClick={() => update("revisit")}><ButtonLabel>Revisit later</ButtonLabel></Button>
          </div>
        </li>;
      })}</ul>}
    <p className="mt-2 text-xs text-subtle">“I understand” becomes available after a current reviewed answer to that question. Changed documents require another check.</p>
    {notice && <p role="status" className="my-2 text-sm">{notice.text}</p>}
    <Button type="button" size="md" className="min-h-11" variant="neutral-light" disabled={busy} onClick={() => { setLoadError(""); setRefresh(value => value + 1); }}><ButtonLabel>Refresh checklist</ButtonLabel></Button>
    </details>
  </section>;
}
