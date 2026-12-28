"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { RiFileCopyLine } from "@create-ui/assets/icons";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ShieldCheckIcon,
} from "@/components/brand/AssurelyIcons";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Checkbox } from "@/components/createui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/createui/field";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { Input } from "@/components/createui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/createui/select";
import ProgressPath from "@/components/ui/ProgressPath";
import { postMessage, updateConsent } from "@/lib/api-client";
import { intakeQuestion, priorities, budgets, covers, type Intake } from "@/lib/intake";
import { announceWorkspaceCaseChange, formatCaseReference } from "@/lib/workspace-case";
import { useCaseTask } from "@/hooks/use-case-task";
import styles from "./intake.module.css";

const steps = ["Your household", "Your priorities", "Your budget", "Existing cover"];
const titles = [
  "Who would you like to protect?",
  "What matters most to you?",
  "What annual premium range feels comfortable?",
  "Are you already covered?",
];

type IntakeFieldErrorKey =
  | "adults"
  | "children"
  | "age"
  | "city"
  | "budget"
  | "cover"
  | "consent";

export default function IntakePage() {
  const [step, setStep] = useState(1);
  const [answers, setAnswers] = useState<Intake>({
    adults: "",
    children: "",
    age: "",
    city: "",
    priorities: [],
    budget: "",
    cover: "",
  });
  const [consent, setConsent] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<IntakeFieldErrorKey, string>>
  >({});
  const [copiedId, setCopiedId] = useState(false);
  const [result, setResult] = useState<{ session: string; reply: string } | null>(null);
  const [caseId, setCaseId] = useState("");
  const { run, busy, notice } = useCaseTask("intake");
  const reduceMotion = useReducedMotion();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    headingRef.current?.focus();
  }, [step, result]);

  function focusFirstInvalid(errors: Partial<Record<IntakeFieldErrorKey, string>>) {
    const firstKey = Object.keys(errors)[0] as IntakeFieldErrorKey | undefined;
    if (!firstKey) return;
    queueMicrotask(() => {
      const targetId =
        firstKey === "age"
          ? "eldest-age"
          : firstKey === "consent"
            ? "intake-consent"
            : null;
      if (targetId) {
        document.getElementById(targetId)?.focus();
        return;
      }
      const selector =
        firstKey === "adults"
          ? '[aria-label="Adults to cover"] button, [aria-label="Adults to cover"]'
          : firstKey === "children"
            ? '[aria-label="Children to cover"] button, [aria-label="Children to cover"]'
            : firstKey === "city"
              ? '[aria-label="Where would you seek treatment?"] button, [aria-label="Where would you seek treatment?"]'
              : firstKey === "budget"
                ? 'input[name="budget"]'
                : 'input[name="cover"]';
      document.querySelector<HTMLElement>(selector)?.focus();
    });
  }

  const update = (key: keyof Intake, value: string | string[]) => {
    setFieldErrors((previous) => {
      if (!(key in previous)) return previous;
      const next = { ...previous };
      delete next[key as IntakeFieldErrorKey];
      return next;
    });
    setAnswers((previous) => ({ ...previous, [key]: value }));
  };

  async function copySession() {
    if (!result?.session || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(result.session);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      /* Clipboard permission unavailable. */
    }
  }

  return (
    <section className={styles.page} aria-labelledby="intake-heading">
      <div className={styles.ambient} aria-hidden="true" />
      <div className={styles.shell}>
        <header className={styles.pageHeader}>
          <div className={styles.headerMark}>
            <AssurelyMark size={30} animated={false} />
            <span>
              HEALTH COVER <small>A GUIDED STARTING POINT</small>
            </span>
          </div>
          <Button asChild variant="neutral-light" appearance="ghost" size="sm" className="min-h-11">
            <Link href="/" className={styles.exitLink}>
              <ButtonLabel>Back to the overview ↗</ButtonLabel>
            </Link>
          </Button>
        </header>

        <div className={styles.layout}>
          <aside className={styles.story}>
            <span className={styles.storyLabel}>
              <span aria-hidden="true" />
              A CLEARER START
            </span>
            <p
              id="page-title"
              className="my-[24px_17px] font-display text-[clamp(38px,4.3vw,58px)] font-normal leading-[1.08] tracking-[-0.045em] [&_em]:font-normal [&_em]:text-[var(--intake-sky)] dark:[&_em]:text-[#9FC8CA]"
            >
              Your needs,
              <br />
              <em>before the fine print.</em>
            </p>
            <p className={styles.storyCopy}>
              Organize your preferences, then send them to your health-cover case. Your answers stay in this page until you choose to submit.
            </p>
            <div className={styles.storyPath}>
              {steps.map((label, index) => {
                const isActive = step === index + 1;
                const isDone = step > index + 1 || Boolean(result);
                return (
                  <div
                    className={`${styles.pathItem} ${isActive ? styles.pathActive : ""} ${
                      isDone ? styles.pathComplete : ""
                    }`}
                    key={label}
                  >
                    <span className={styles.pathNumber}>
                      {isDone ? "✓" : `0${index + 1}`}
                    </span>
                    <span>{label}</span>
                  </div>
                );
              })}
            </div>
            <div className={styles.storyNote}>
              <span className={styles.noteSeal} aria-hidden="true">
                <ShieldCheckIcon size={16} accent="gold" />
              </span>
              <p>
                <strong>Signed-in workspace only.</strong> No answers or account tokens are saved in browser storage.{" "}
                <Link href="/workspace" className="underline">
                  Return to workspace ↗
                </Link>
              </p>
            </div>
          </aside>

          <div className={styles.formColumn}>
            <div className={styles.formMeta}>
              <span>YOUR COVER, YOUR WAY</span>
              <span>STEP 0{step} / 04</span>
            </div>
            <div className={styles.progressWrap}>
              <ProgressPath currentStep={step} totalSteps={4} labels={steps} />
            </div>

            {result ? (
              <motion.div
                initial={reduceMotion ? false : { opacity: 0, transform: "translateY(8px)" }}
                animate={{ opacity: 1, transform: "translateY(0px)" }}
                transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                className={styles.formCard}
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="success" appearance="soft" size="md" shape="pill" leading={<CheckIcon size={14} />}>
                    Case submitted
                  </Badge>
                  <Badge variant="neutral" appearance="outline" size="sm" shape="pill">
                    {formatCaseReference(result.session)}
                  </Badge>
                </div>
                <h1 ref={headingRef} id="intake-heading" tabIndex={-1} className="font-display text-heading-h3 text-strongest focus-visible:outline-2 focus-visible:outline-offset-2">Case submitted.</h1>
                <p role="status" className="mt-3 text-body-sm text-body leading-relaxed">
                  {result.reply}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-light bg-weakest p-3 text-body-xs text-placeholder">
                  <span>Case ID:</span>
                  <code className="break-all font-numeric text-strongest">{result.session}</code>
                  <Button
                    type="button"
                    variant="neutral-light"
                    appearance="ghost"
                    size="xs"
                    className="min-h-11 px-3"
                    onClick={() => void copySession()}
                  >
                    {copiedId ? <CheckIcon size={14} /> : <RiFileCopyLine />}
                    <ButtonLabel>{copiedId ? "Copied" : "Copy"}</ButtonLabel>
                  </Button>
                </div>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Button asChild variant="primary" appearance="solid" size="lg" className="min-h-11">
                    <Link href={`/workspace#${result.session}`}>
                      <ButtonLabel>Continue this case</ButtonLabel>
                      <ArrowRightIcon size={16} />
                    </Link>
                  </Button>
                  <Button asChild variant="neutral-light" appearance="outline" size="lg" className="min-h-11">
                    <Link href={`/handoff#${result.session}`}>
                      <ButtonLabel>Check review status</ButtonLabel>
                    </Link>
                  </Button>
                </div>
              </motion.div>
            ) : (
              <form
                noValidate
                className={styles.formCard}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (step === 1) {
                    const nextErrors: Partial<Record<IntakeFieldErrorKey, string>> = {};
                    if (!answers.adults) {
                      nextErrors.adults = "Select the number of adults to cover.";
                    }
                    if (!answers.children) {
                      nextErrors.children = "Select the number of children to cover.";
                    }
                    if (
                      !/^\d{2}$/.test(answers.age) ||
                      Number(answers.age) < 18 ||
                      Number(answers.age) > 99
                    ) {
                      nextErrors.age = "Enter an age between 18 and 99.";
                    }
                    if (!answers.city) {
                      nextErrors.city = "Select a treatment city profile.";
                    }
                    if (Object.keys(nextErrors).length > 0) {
                      setFieldErrors(nextErrors);
                      focusFirstInvalid(nextErrors);
                      return;
                    }
                    setFieldErrors({});
                    setStep(2);
                    return;
                  }
                  if (step === 2) {
                    setFieldErrors({});
                    setStep(3);
                    return;
                  }
                  if (step === 3) {
                    if (!answers.budget) {
                      const budgetErrors = {
                        budget: "Select an annual premium range preference to continue.",
                      };
                      setFieldErrors(budgetErrors);
                      focusFirstInvalid(budgetErrors);
                      return;
                    }
                    setFieldErrors({});
                    setStep(4);
                    return;
                  }
                  const step4Errors: Partial<Record<IntakeFieldErrorKey, string>> = {};
                  if (!answers.cover) {
                    step4Errors.cover = "Select your current cover status to continue.";
                  }
                  if (!consent) {
                    step4Errors.consent = "Allow comparison processing before submitting.";
                  }
                  if (Object.keys(step4Errors).length > 0) {
                    setFieldErrors(step4Errors);
                    focusFirstInvalid(step4Errors);
                    return;
                  }
                  setFieldErrors({});
                  void run(async ({ signal, commit }) => {
                    const question = intakeQuestion(answers);
                    await updateConsent("process_comparison", "grant", { signal });
                    const id = caseId || crypto.randomUUID();
                    setCaseId(id);
                    const response = await postMessage(id, question, undefined, { signal });
                    commit(() => {
                      announceWorkspaceCaseChange(response.session_id);
                      setResult({ session: response.session_id, reply: response.reply });
                    });
                  });
                }}
              >
                <motion.div
                  key={step}
                  initial={reduceMotion ? false : { opacity: 0, transform: "translateY(6px)" }}
                  animate={{ opacity: 1, transform: "translateY(0px)" }}
                  transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                >
                  <div className={styles.stepIntro}>
                    <span className={styles.stepEyebrow}>{steps[step - 1]}</span>
                    <h1 ref={headingRef} id="intake-heading" tabIndex={-1} className="focus-visible:outline-2 focus-visible:outline-offset-2">{titles[step - 1]}</h1>
                    <p>Share only details needed for the health-cover conversation.</p>
                  </div>

                  <fieldset disabled={busy}>
                    <legend className="sr-only">{steps[step - 1]}</legend>
                    {step === 1 && (
                      <div className={styles.fieldGrid}>
                        <Field size="md" invalid={Boolean(fieldErrors.adults)}>
                          <FieldLabel>Adults to cover</FieldLabel>
                          <Select
                            aria-label="Adults to cover"
                            selectedKey={answers.adults || null}
                            onSelectionChange={(value) => update("adults", String(value ?? ""))}
                          >
                            <SelectTrigger className="min-h-11">
                              <SelectValue placeholder="Select number" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                {[1, 2, 3].map((value) => (
                                  <SelectItem key={value} id={String(value)}>
                                    {String(value)}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                          <FieldError>{fieldErrors.adults}</FieldError>
                        </Field>

                        <Field size="md" invalid={Boolean(fieldErrors.children)}>
                          <FieldLabel>Children to cover</FieldLabel>
                          <Select
                            aria-label="Children to cover"
                            selectedKey={answers.children || null}
                            onSelectionChange={(value) => update("children", String(value ?? ""))}
                          >
                            <SelectTrigger className="min-h-11">
                              <SelectValue placeholder="Select number" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                {[0, 1, 2, 3].map((value) => (
                                  <SelectItem key={value} id={String(value)}>
                                    {String(value)}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                          <FieldError>{fieldErrors.children}</FieldError>
                        </Field>

                        <Field size="md" invalid={Boolean(fieldErrors.age)}>
                          <FieldLabel htmlFor="eldest-age">Age of the eldest member</FieldLabel>
                          <Input
                            id="eldest-age"
                            type="number"
                            min={18}
                            max={99}
                            step={1}
                            required
                            aria-invalid={Boolean(fieldErrors.age) || undefined}
                            placeholder="18–99"
                            value={answers.age}
                            onChange={(e) => update("age", e.target.value)}
                          />
                          <FieldError>{fieldErrors.age}</FieldError>
                        </Field>

                        <Field size="md" invalid={Boolean(fieldErrors.city)}>
                          <FieldLabel>Where would you seek treatment?</FieldLabel>
                          <Select
                            aria-label="Where would you seek treatment?"
                            selectedKey={answers.city || null}
                            onSelectionChange={(value) => update("city", String(value ?? ""))}
                          >
                            <SelectTrigger className="min-h-11">
                              <SelectValue placeholder="Select a city profile" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectItem id="tier_1">Metro or major city</SelectItem>
                                <SelectItem id="tier_2">State capital or regional hub</SelectItem>
                                <SelectItem id="tier_3">Another town or city</SelectItem>
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                          <FieldError>{fieldErrors.city}</FieldError>
                        </Field>
                      </div>
                    )}

                    {step === 2 && (
                      <div className={styles.optionGrid}>
                        {priorities.map((priority) => (
                          <label key={priority} className={styles.checkOption}>
                            <input
                              type="checkbox"
                              aria-label={priority}
                              checked={answers.priorities.includes(priority)}
                              onChange={(e) =>
                                update(
                                  "priorities",
                                  e.target.checked
                                    ? [...answers.priorities, priority]
                                    : answers.priorities.filter((item) => item !== priority)
                                )
                              }
                            />
                            <span>{priority}</span>
                            <span className={styles.checkMark} aria-hidden="true">
                              {answers.priorities.includes(priority) ? "✓" : "+"}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}

                    {step === 3 && (
                      <Field size="md" invalid={Boolean(fieldErrors.budget)}>
                        <p className="text-body-xs text-placeholder">
                          These are your budget preferences; they are not insurer premium quotations.
                        </p>
                        <div
                          role="radiogroup"
                          aria-label="Annual premium range"
                          aria-invalid={Boolean(fieldErrors.budget) || undefined}
                          className={styles.radioStack}
                        >
                          {budgets.map((budget) => (
                            <label className={styles.radioOption} key={budget}>
                              <input
                                type="radio"
                                name="budget"
                                aria-label={budget}
                                checked={answers.budget === budget}
                                onChange={() => update("budget", budget)}
                              />
                              <span className={styles.radioDot} aria-hidden="true" />
                              <span>{budget}</span>
                            </label>
                          ))}
                        </div>
                        <FieldError>{fieldErrors.budget}</FieldError>
                      </Field>
                    )}

                    {step === 4 && (
                      <div className="flex flex-col gap-4">
                        <Field size="md" invalid={Boolean(fieldErrors.cover)}>
                          <div
                            role="radiogroup"
                            aria-label="Existing cover status"
                            aria-invalid={Boolean(fieldErrors.cover) || undefined}
                            className={styles.radioStack}
                          >
                            {covers.map((cover) => (
                              <label className={styles.radioOption} key={cover}>
                                <input
                                  type="radio"
                                  name="cover"
                                  aria-label={cover}
                                  checked={answers.cover === cover}
                                  onChange={() => update("cover", cover)}
                                />
                                <span className={styles.radioDot} aria-hidden="true" />
                                <span>{cover}</span>
                              </label>
                            ))}
                          </div>
                          <FieldError>{fieldErrors.cover}</FieldError>
                        </Field>

                        <div className="rounded-xl border border-light bg-weakest p-3.5">
                          <Field size="md" invalid={Boolean(fieldErrors.consent)}>
                            <div className="flex items-start gap-2.5">
                              <Checkbox
                                id="intake-consent"
                                variant="primary"
                                size="sm"
                                checked={consent}
                                aria-invalid={Boolean(fieldErrors.consent) || undefined}
                                onCheckedChange={(checked) => {
                                  setFieldErrors((previous) => {
                                    if (!previous.consent) return previous;
                                    const next = { ...previous };
                                    delete next.consent;
                                    return next;
                                  });
                                  setConsent(checked === true);
                                }}
                              />
                              <FieldLabel htmlFor="intake-consent" className="font-normal leading-snug">
                                I allow these details to be processed for my comparison. This does not opt me into saved profiles or updates.
                              </FieldLabel>
                            </div>
                            <FieldError>{fieldErrors.consent}</FieldError>
                          </Field>
                        </div>
                      </div>
                    )}
                  </fieldset>
                </motion.div>

                <div className={styles.formFooter}>
                  <Button
                    type="button"
                    variant="neutral-light"
                    appearance="ghost"
                    size="md"
                    className="min-h-11"
                    disabled={busy || step === 1}
                    onClick={() => {
                      setFieldErrors({});
                      setStep(step - 1);
                    }}
                  >
                    <ArrowLeftIcon size={16} />
                    <ButtonLabel>Back</ButtonLabel>
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    appearance="solid"
                    size="md"
                    className="min-h-11"
                    disabled={busy}
                    loading={busy}
                  >
                    <ButtonLabel>{step < 4 ? "Continue" : "Submit my case"}</ButtonLabel>
                    <ArrowRightIcon size={16} />
                  </Button>
                </div>
              </form>
            )}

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

            {!result && caseId && (
              <p className="mt-3 text-body-xs text-placeholder">
                If submission could not be confirmed,{" "}
                <Link href={`/workspace#${caseId}`} className="text-primary-base underline">
                  check this case status
                </Link>{" "}
                before submitting again.
              </p>
            )}
          </div>
        </div>

        <footer className={styles.pageFoot}>
          <span>HEALTH INSURANCE · INDIA</span>
          <span>Clear questions make for a clearer conversation.</span>
        </footer>
      </div>
    </section>
  );
}
