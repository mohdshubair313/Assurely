"use client";

import { useRef, useState } from "react";
import {
  RiChat3Line,
  RiHistoryLine,
  RiRefreshLine,
  RiSendPlane2Line,
  RiEqualizerLine,
  RiSparklingLine,
  RiVoiceprintLine,
} from "@create-ui/assets/icons";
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

const EXAMPLE_PROMPTS = [
  "When does my waiting period end?",
  "How much might I pay for this bill?",
  "Cross-check my CIS",
] as const;

export default function PrivatePolicyConversation({
  policy,
  policies,
}: {
  policy: PrivatePolicy;
  policies: PrivatePolicy[];
}) {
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

  const save = (answer: PrivateAnswer) =>
    setAnswers((previous) => [
      ...previous.filter((item) => item.turn_id !== answer.turn_id),
      answer,
    ]);

  const context = {
    ...(benefit.trim() ? { benefit: benefit.trim() } : {}),
    ...(condition.trim() ? { condition: condition.trim() } : {}),
    ...(asOf ? { as_of: asOf } : {}),
  };

  return (
    <section
      aria-labelledby="private-conversation-heading"
      className="rounded-2xl border border-light bg-weakest p-5 sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="primary" appearance="soft" size="sm" shape="pill">
            Step 4
          </Badge>
          <h3
            id="private-conversation-heading"
            className="text-heading-h6 font-semibold text-strongest"
          >
            Ask about this policy
          </h3>
        </div>
        <span className="text-body-xs text-placeholder">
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
                  request_key: key(`ask:${member}:${question}:${JSON.stringify(context)}`),
                  question,
                  inputs: context,
                },
                signal
              );
              commit(() => {
                save(result);
                setQuestion("");
              });
            });
          }}
        >
          <FieldGroup>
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
              {EXAMPLE_PROMPTS.map((example) => (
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

            <Accordion type="single" collapsible appearance="outline-rounded">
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
            </Accordion>

            <div className={styles.actions}>
              <Button
                type="submit"
                variant="primary"
                appearance="solid"
                size="md"
                loading={busy}
                disabled={!member || !ready}
              >
                <RiSendPlane2Line />
                <ButtonLabel>Ask about selected policy</ButtonLabel>
              </Button>
              <Button
                type="button"
                variant="neutral-light"
                appearance="outline"
                size="sm"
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
                  })
                }
              >
                <RiHistoryLine />
                <ButtonLabel>Load this conversation</ButtonLabel>
              </Button>
            </div>

            <Accordion type="single" collapsible appearance="ghost-underline">
              <AccordionItem value="developer-preview">
                <AccordionTrigger icon={<RiVoiceprintLine />}>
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
                        size="sm"
                        disabled={busy || !member || !question.trim()}
                        onClick={() =>
                          void run(async ({ signal, commit }) => {
                            const result = await askPrivateQuestion(
                              policy.id,
                              member,
                              {
                                request_key: key(
                                  `simulation:${member}:${question}:${JSON.stringify(context)}`
                                ),
                                question,
                                inputs: context,
                              },
                              signal,
                              true
                            );
                            commit(() => save(result));
                          })
                        }
                      >
                        <RiVoiceprintLine />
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
        {answers.map((answer) => (
          <article
            key={answer.turn_id}
            className="flex flex-col gap-3 rounded-xl border border-light bg-static p-4 shadow-neutral-2xs"
            data-testid="private-answer"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-body-xs text-placeholder">
                <RiChat3Line className="size-4 text-primary-base" aria-hidden="true" />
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

            <PrivatePolicyEvidence key={answer.display_until} answer={answer} />

            {answer.review_reference && (
              <p className="text-body-xs text-placeholder">
                Review reference: <span className="font-numeric">{answer.review_reference}</span>. No advisor connection or approval is implied.
              </p>
            )}

            {answer.missing_inputs.some((input) => input.kind !== "documents") && (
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
              {answer.missing_inputs.some((input) => input.kind !== "documents") && (
                <Button
                  type="button"
                  variant="primary"
                  appearance="solid"
                  size="md"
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
                    })
                  }
                >
                  <ButtonLabel>Continue this question</ButtonLabel>
                </Button>
              )}
              <Button
                type="button"
                variant="neutral-light"
                appearance="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async ({ signal, commit }) => {
                    const result = await refreshPrivateAnswer(
                      policy.id,
                      answer.turn_id,
                      signal
                    );
                    commit(() => save(result));
                  })
                }
              >
                <RiRefreshLine />
                <ButtonLabel>Refresh this answer</ButtonLabel>
              </Button>
            </div>
          </article>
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
  );
}
