"use client";

import { useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  RiHistoryLine,
  RiSendPlane2Line,
  RiEqualizerLine,
} from "@create-ui/assets/icons";
import {
  ChatIcon,
  RefreshIcon,
  SparkBeaconIcon,
  VoiceWaveIcon,
} from "@/components/brand/AssurelyIcons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Chip } from "@/components/createui/chip";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { Input } from "@/components/createui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem } from "@/components/createui/select";
import { askPrivateQuestion, privateAnswer, privateRequest, refreshPrivateAnswer, type PrivateAnswer, type PrivatePolicy } from "@/lib/private-policy-api";
import { object } from "@/lib/api-contracts";
import { useCaseTask } from "@/hooks/use-case-task";
import { usePrivateWorkspaceReady } from "@/hooks/use-private-workspace-ready";
import { missingPolicyInputs } from "@/lib/private-policy-inputs";
import styles from "@/app/(product)/workspace/workspace.module.css";
import PrivatePolicyInputs from "./PrivatePolicyInputs";
import PrivatePolicyEvidence from "./PrivatePolicyEvidence";
import PrivatePolicyLearning from "./PrivatePolicyLearning";

const EXAMPLE_PROMPTS = [
  "When does my waiting period end?",
  "How much might I pay for this bill?",
  "Cross-check my CIS",
] as const;

const LIFE_TOPIC_OPTIONS = [
  { id: "benefits", name: "Benefits" },
  { id: "exclusions", name: "Exclusions" },
  { id: "declarations", name: "Declarations" },
  { id: "grace", name: "Grace period" },
  { id: "lapse", name: "Lapse conditions" },
  { id: "revival", name: "Revival conditions" },
] as const;

const LIFE_PREMIUM_OPTIONS = [
  { id: "unknown", name: "Not sure yet" },
  { id: "paid", name: "Paid" },
  { id: "unpaid", name: "Unpaid" },
] as const;

function todayInIST(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
}

export default function PrivatePolicyConversation({
  policy,
  policies,
}: {
  policy: PrivatePolicy;
  policies: PrivatePolicy[];
}) {
  const ready = usePrivateWorkspaceReady();
  const life = policy.product_kind === "life";
  const [lifeTopic, setLifeTopic] = useState("benefits");
  const [premiumDue, setPremiumDue] = useState("");
  const [firstUnpaid, setFirstUnpaid] = useState("");
  const [premiumStatus, setPremiumStatus] = useState("unknown");
  const reduceMotion = useReducedMotion();
  const [member, setMember] = useState(policy.members[0]?.id ?? "");
  const [question, setQuestion] = useState("");
  const [benefit, setBenefit] = useState("");
  const [condition, setCondition] = useState("");
  const [asOf, setAsOf] = useState("");
  const [answers, setAnswers] = useState<PrivateAnswer[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const keys = useRef(new Map<string, string>());
  const { run, busy, notice, pendingAction } = useCaseTask(`private-conversation:${policy.id}:${member}`);

  const key = (scope: string) => {
    if (!keys.current.has(scope)) keys.current.set(scope, crypto.randomUUID());
    return keys.current.get(scope)!;
  };

  const save = (answer: PrivateAnswer) =>
    setAnswers((previous) => [
      ...previous.filter((item) => item.turn_id !== answer.turn_id),
      answer,
    ]);

  const refreshAnswer = (answer: PrivateAnswer) =>
    void run(async ({ signal, commit }) => {
      const result = await refreshPrivateAnswer(
        policy.id,
        answer.turn_id,
        signal
      );
      commit(() => save(result));
    }, `refresh:${answer.turn_id}`);

  const lifeContext = { topic: lifeTopic, member_id: member, as_of: asOf || todayInIST(), premium_status: premiumStatus, ...(premiumDue ? { premium_due: premiumDue } : {}), ...(firstUnpaid ? { first_unpaid_premium_due: firstUnpaid } : {}) };
  const requestInputs = life ? { life_inputs: lifeContext } : { inputs: { ...(benefit.trim() ? { benefit: benefit.trim() } : {}), ...(condition.trim() ? { condition: condition.trim() } : {}), ...(asOf ? { as_of: asOf } : {}) } };


  return (
    <>
    {!life && member && ready && <PrivatePolicyLearning key={`${policy.id}:${policy.revision}:${member}`} policy={policy} member={member} answers={answers} onQuestion={setQuestion} />}
    <section
      aria-labelledby="private-conversation-heading"
      className={styles.subPanel}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className={`${styles.verifiedChip} shrink-0 whitespace-nowrap`}>Step 4</span>
          <h3
            id="private-conversation-heading"
            className="text-heading-h6 font-semibold text-strongest"
          >
            Ask about this policy
          </h3>
        </div>
        <span className={styles.sourceChip}>
          Answers cite exact pages and dates
        </span>
      </div>

      <FieldGroup>
        <Field size="md">
          <FieldLabel>Selected family member</FieldLabel>
          <Select
            aria-label="Selected family member"
            selectedKey={member || null}
            onSelectionChange={(value) => {
              setMember(String(value ?? ""));
              setAnswers([]);
              setValues({});
              setQuestion("");
              setBenefit("");
              setCondition("");
              setAsOf("");
            }}
            isDisabled={busy}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {policy.members.map((item) => (
                  <SelectItem key={item.id} id={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async ({ signal, commit }) => {
              const result = await askPrivateQuestion(
                policy.id,
                member,
                {
                  request_key: key(`ask:${member}:${question.trim()}:${JSON.stringify(requestInputs)}`),
                  question: question.trim(),
                  ...requestInputs,
                },
                signal
              );
              commit(() => {
                save(result);
                setQuestion("");
              });
            }, "ask");
          }}
        >
          <FieldGroup>
            {life && <>
              <Field size="md">
                <FieldLabel>Life policy topic</FieldLabel>
                <Select
                  aria-label="Life policy topic"
                  selectedKey={lifeTopic}
                  onSelectionChange={(value) => setLifeTopic(String(value ?? "benefits"))}
                  isDisabled={busy}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {LIFE_TOPIC_OPTIONS.map((option) => (
                        <SelectItem key={option.id} id={option.id}>
                          {option.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field><FieldLabel htmlFor="life-as-of">Date to check</FieldLabel><Input id="life-as-of" type="date" disabled={busy} value={asOf} onChange={e => setAsOf(e.target.value)} /></Field>
              <Field><FieldLabel htmlFor="life-premium-due">Premium due date (if relevant)</FieldLabel><Input id="life-premium-due" type="date" disabled={busy} value={premiumDue} onChange={e => setPremiumDue(e.target.value)} /></Field>
              <Field><FieldLabel htmlFor="life-first-unpaid">First unpaid premium due date (if relevant)</FieldLabel><Input id="life-first-unpaid" type="date" disabled={busy} value={firstUnpaid} onChange={e => setFirstUnpaid(e.target.value)} /></Field>
              <Field size="md">
                <FieldLabel>Premium payment status</FieldLabel>
                <Select
                  aria-label="Premium payment status"
                  selectedKey={premiumStatus}
                  onSelectionChange={(value) => setPremiumStatus(String(value ?? "unknown"))}
                  isDisabled={busy}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {LIFE_PREMIUM_OPTIONS.map((option) => (
                        <SelectItem key={option.id} id={option.id}>
                          {option.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <p className="text-sm">Payment alone does not confirm revival. Insurer confirmation needs independent review. If more details are requested, update these fields and send your question again.</p>
            </>}
            <Field size="md">
              <FieldLabel htmlFor="private-question">Your policy question</FieldLabel>
              <Input
                id="private-question"
                required
                maxLength={4000}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="When does my waiting period end?"
              />
              <FieldDescription>
                Pick a common question or type your own in plain language.
              </FieldDescription>
            </Field>

            <div className="flex flex-wrap items-center gap-2" aria-label="Example policy questions">
              {(life ? ["Explain my life policy benefits", "Explain the revival conditions", "Explain the exclusions"] : EXAMPLE_PROMPTS).map((example) => (
                <Chip
                  key={example}
                  variant="neutral"
                  appearance="outline"
                  size="md"
                  shape="pill"
                  className="h-auto min-h-11 min-w-0 max-w-full whitespace-normal break-words py-2 text-left [&_[data-slot=chip-action]]:min-w-0 [&_[data-slot=chip-action]]:max-w-full [&_[data-slot=chip-label]]:min-w-0 [&_[data-slot=chip-label]]:break-words"
                  selected={question === example}
                  disabled={busy}
                  onClick={() => { setQuestion(example); if (life) setLifeTopic(example.includes("revival") ? "revival" : example.includes("exclusions") ? "exclusions" : "benefits"); }}
                >
                  <SparkBeaconIcon size={13} accent="gold" aria-hidden="true" />
                  {example}
                </Chip>
              ))}
            </div>

            {!life && <Accordion type="single" collapsible appearance="outline-rounded">
              <AccordionItem value="specific-context">
                <AccordionTrigger icon={<RiEqualizerLine />}>
                  <span>Specific benefit, condition or calculation date (optional)</span>
                </AccordionTrigger>
                <AccordionContent>
                  <FieldGroup>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field size="md">
                        <FieldLabel htmlFor="private-benefit">Benefit to check</FieldLabel>
                        <Input
                          id="private-benefit"
                          maxLength={100}
                          value={benefit}
                          onChange={(event) => setBenefit(event.target.value)}
                          placeholder="PED, maternity or another named benefit"
                        />
                      </Field>
                      <Field size="md">
                        <FieldLabel htmlFor="private-condition">
                          Condition or treatment to check
                        </FieldLabel>
                        <Input
                          id="private-condition"
                          maxLength={100}
                          value={condition}
                          onChange={(event) => setCondition(event.target.value)}
                        />
                      </Field>
                    </div>
                    <Field size="md" className="sm:max-w-xs">
                      <FieldLabel htmlFor="private-as-of">Calculate as of</FieldLabel>
                      <Input
                        id="private-as-of"
                        type="date"
                        value={asOf}
                        onChange={(event) => setAsOf(event.target.value)}
                      />
                    </Field>
                  </FieldGroup>
                </AccordionContent>
              </AccordionItem>
            </Accordion>}

            <div className={styles.actions}>
              <Button
                type="submit"
                variant="primary"
                appearance="solid"
                size="md"
                className="min-h-11"
                loading={pendingAction === "ask"}
                disabled={busy || !member || !ready || !question.trim()}
              >
                <RiSendPlane2Line />
                <ButtonLabel>Ask about selected policy</ButtonLabel>
              </Button>
              <Button
                type="button"
                variant="neutral-light"
                appearance="outline"
                size="md"
                className="min-h-11"
                loading={pendingAction === "load"}
                disabled={busy || !ready}
                onClick={() =>
                  void run(async ({ signal, commit }) => {
                    const data = object(
                      await privateRequest(`customer-policies/${policy.id}/questions`, undefined, signal)
                    );
                    if (!Array.isArray(data.answers)) {
                      throw new Error("Conversation could not be loaded.");
                    }
                    const result = data.answers
                      .map((value) => privateAnswer(value, policy.id))
                      .filter((answer) => answer.member_id === member);
                    commit(() => setAnswers(result));
                  }, "load")
                }
              >
                <RiHistoryLine />
                <ButtonLabel>Load this conversation</ButtonLabel>
              </Button>
            </div>

            <Accordion type="single" collapsible appearance="ghost-underline">
              <AccordionItem value="developer-preview">
                <AccordionTrigger icon={<VoiceWaveIcon size={15} accent="sky" />}>
                  <span>Developer preview</span>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="flex flex-col gap-2">
                    <p className="text-body-xs text-placeholder">
                      This checks the text response for a simulated voice turn. It does not start an audio conversation.
                    </p>
                    <div>
                      <Button
                        type="button"
                        variant="neutral-light"
                        appearance="outline"
                        size="md"
                        className="min-h-11"
                        loading={pendingAction === "simulate"}
                        disabled={busy || !member || !question.trim()}
                        onClick={() =>
                          void run(async ({ signal, commit }) => {
                            const result = await askPrivateQuestion(
                              policy.id,
                              member,
                              {
                                request_key: key(
                                  `simulation:${member}:${question.trim()}:${JSON.stringify(requestInputs)}`
                                ),
                                question: question.trim(),
                                ...requestInputs,
                              },
                              signal,
                              true
                            );
                            commit(() => save(result));
                          }, "simulate")
                        }
                      >
                        <VoiceWaveIcon size={15} />
                        <ButtonLabel>Preview a simulated response</ButtonLabel>
                      </Button>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </FieldGroup>
        </form>
      </FieldGroup>

      <div
        role="log"
        aria-label="Private policy conversation"
        aria-live="polite"
        className="mt-5 flex flex-col gap-4"
      >
        {answers.length === 0 && (
          <div className={styles.emptyState}>
            <ChatIcon size={17} accent="sky" aria-hidden="true" />
            <span>
              No questions asked yet for this member. Pick a prompt above or write your own question.
            </span>
          </div>
        )}
        {answers.map((answer) => (
          <motion.article
            key={answer.turn_id}
            initial={reduceMotion ? false : { opacity: 0, transform: "translateY(8px)" }}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            className="flex flex-col gap-3 rounded-2xl border border-[var(--ws-line-strong)] border-l-[3px] border-l-[#c39445] bg-[var(--ws-surface)] p-5 shadow-neutral-2xs"
            data-testid="private-answer"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-body-xs text-placeholder">
                <ChatIcon size={15} accent="sky" aria-hidden="true" />
                <span>
                  Member:{" "}
                  {policy.members.find((item) => item.id === answer.member_id)?.name ??
                    "Selected member"}
                </span>
              </div>
              {answer.simulated && (
                <Badge variant="info" appearance="outline" size="xs" shape="pill">
                  Simulated local voice boundary
                </Badge>
              )}
            </div>

            <p className="text-body-md font-semibold text-strongest">{answer.question}</p>

            {answer.simulated && (
              <p className="text-body-xs text-placeholder">
                Simulated local voice boundary. No audio, provider call or billing.
              </p>
            )}

            <PrivatePolicyEvidence
              key={answer.display_until}
              answer={answer}
              refreshing={pendingAction === `refresh:${answer.turn_id}`}
              onRefresh={() => refreshAnswer(answer)}
            />

            {answer.review_reference && (
              <p className="text-body-xs text-placeholder">
                Review reference: <span className="font-mono">{answer.review_reference}</span>. No advisor connection or approval is implied.
              </p>
            )}

            {!life && answer.missing_inputs.some((input) => input.kind !== "documents") && (
              <PrivatePolicyInputs
                answer={answer}
                policy={policy}
                policies={policies}
                values={values}
                onChange={(inputKey, value) =>
                  setValues((previous) => ({ ...previous, [inputKey]: value }))
                }
              />
            )}

            <div className={styles.actions}>
              {!life && answer.missing_inputs.some((input) => input.kind !== "documents") && (
                <Button
                  type="button"
                  variant="primary"
                  appearance="solid"
                  size="md"
                  className="min-h-11"
                  loading={pendingAction === `continue:${answer.turn_id}`}
                  disabled={busy}
                  onClick={() =>
                    void run(async ({ signal, commit }) => {
                      const inputs = missingPolicyInputs(answer, values, policy);
                      const result = await askPrivateQuestion(
                        policy.id,
                        answer.member_id,
                        {
                          request_key: key(
                            `follow:${answer.turn_id}:${JSON.stringify(inputs)}`
                          ),
                          turn_id: answer.turn_id,
                          question: answer.question,
                          inputs,
                        },
                        signal
                      );
                      commit(() => save(result));
                    }, `continue:${answer.turn_id}`)
                  }
                >
                  <ButtonLabel>Continue this question</ButtonLabel>
                </Button>
              )}
              <Button
                type="button"
                variant="neutral-light"
                appearance="outline"
                size="md"
                className="min-h-11"
                loading={pendingAction === `refresh:${answer.turn_id}`}
                disabled={busy}
                onClick={() => refreshAnswer(answer)}
              >
                <RefreshIcon size={14} />
                <ButtonLabel>Refresh this answer</ButtonLabel>
              </Button>
            </div>
          </motion.article>
        ))}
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
    </>
  );
}
