"use client";

import { useEffect, useState } from "react";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import {
  FileClauseIcon,
  GithubIcon,
  ShieldCheckIcon,
  SparkBeaconIcon,
  VoiceWaveIcon,
} from "@/components/brand/AssurelyIcons";
import { GITHUB_URL } from "@/lib/site-config";
import VoiceOrbGlobe, { type VoiceOrbState } from "./VoiceOrbGlobe";
import { Button, ButtonLabel } from "@/components/createui/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/createui/segmented-control";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import {
  ApiError,
  endVoiceSession,
  getActiveVoiceSession,
  getVoiceEntitlement,
  getVoiceSession,
  sendVoiceDemoPrompt,
  startVoiceSession,
  updateConsent,
  type VoiceEntitlement,
} from "@/lib/api-client";
import styles from "./voice-demo.module.css";

type Language = "en" | "hi" | "hinglish";
type ActiveSession = {
  session_id: string;
  state: string;
  reserved_seconds: number;
  consumed_seconds: number;
  elapsed_seconds: number;
  ai_disclosure: string;
};
type Answer = { answer: string; source: string };

export default function VoiceDemo() {
  const [entitlement, setEntitlement] = useState<VoiceEntitlement | null>(null);
  const [language, setLanguage] = useState<Language>("en");
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    "start" | "end" | "withdraw" | "copay" | "estimate" | "agent_claim" | "human_review" | null
  >(null);
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState<{ key: string; language: Language } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getVoiceEntitlement({ signal: controller.signal }),
      getActiveVoiceSession({ signal: controller.signal }),
    ])
      .then(([available, current]) => {
        setEntitlement(available);
        if (current?.provider === "mock" && ["active", "reserved"].includes(current.state)) {
          setSession(current);
          setElapsed(current.elapsed_seconds);
        }
      })
      .catch(() => setNotice("Voice availability could not be confirmed. Refresh this page to try again."));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!session || session.state !== "active") return;
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [session]);

  const sessionId = session?.session_id;
  const sessionState = session?.state;
  useEffect(() => {
    if (!sessionId || !sessionState || !["active", "reserved"].includes(sessionState)) return;
    const controller = new AbortController();
    let fetching = false;
    const timer = window.setInterval(async () => {
      if (fetching) return;
      fetching = true;
      try {
        const current = await getVoiceSession(sessionId, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setSession(current);
        setElapsed(current.elapsed_seconds);
        if (!["active", "reserved"].includes(current.state)) {
          setAttempt(null);
          setAnswer(null);
          setNotice(`The server confirmed the demo is ${current.state}.`);
          setEntitlement(await getVoiceEntitlement({ signal: controller.signal }));
        }
      } catch {
        if (!controller.signal.aborted) {
          setNotice("The demo state could not be confirmed. Refresh to recover it.");
        }
      } finally {
        fetching = false;
      }
    }, 2000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [sessionId, sessionState]);

  async function start() {
    setBusy(true);
    setPendingAction("start");
    setNotice("");
    setAnswer(null);
    setElapsed(0);
    try {
      const request = attempt ?? { key: crypto.randomUUID(), language };
      setAttempt(request);
      await updateConsent("voice_demo", "grant");
      const result = await startVoiceSession(request.language, request.key);
      setSession({
        session_id: result.session_id,
        state: result.state,
        reserved_seconds: result.reserved_seconds,
        consumed_seconds: result.consumed_seconds,
        elapsed_seconds: result.elapsed_seconds,
        ai_disclosure: result.ai_disclosure,
      });
      if (result.state !== "reserved") setAttempt(null);
      setEntitlement(await getVoiceEntitlement());
    } catch (error) {
      setNotice(
        error instanceof ApiError
          ? error.message
          : "The prototype could not start. Your minutes were not confirmed."
      );
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  }

  async function ask(prompt: "copay" | "estimate" | "agent_claim" | "human_review") {
    if (!session || session.state !== "active") return;
    setBusy(true);
    setPendingAction(prompt);
    setNotice("");
    try {
      setAnswer(await sendVoiceDemoPrompt(session.session_id, prompt));
    } catch (error) {
      setNotice(
        error instanceof ApiError
          ? error.message
          : "The example answer could not be confirmed."
      );
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  }

  async function end() {
    if (!session || !["active", "reserved"].includes(session.state)) return;
    setBusy(true);
    setPendingAction("end");
    setNotice("");
    try {
      const result = await endVoiceSession(session.session_id);
      setSession((current) =>
        current ? { ...current, state: result.state, consumed_seconds: result.consumed_seconds } : current
      );
      setAttempt(null);
      setEntitlement(await getVoiceEntitlement());
    } catch (error) {
      setNotice(
        error instanceof ApiError
          ? error.message
          : "The server could not confirm that the prototype ended."
      );
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  }

  const active = session?.state === "active";
  const pending = session?.state === "reserved";
  async function withdraw() {
    setBusy(true);
    setPendingAction("withdraw");
    setNotice("");
    try {
      await updateConsent("voice_demo", "revoke");
      if (session) setSession(await getVoiceSession(session.session_id));
      setAttempt(null);
      setAnswer(null);
      setEntitlement(await getVoiceEntitlement());
      setNotice("Demo consent withdrawn. Open synthetic sessions were closed.");
    } catch (error) {
      setNotice(
        error instanceof ApiError
          ? error.message
          : "Withdrawal could not be confirmed. Retry."
      );
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  }

  const orbState: VoiceOrbState =
    pendingAction === "start" || pending
      ? "connecting"
      : active
        ? answer
          ? "speaking"
          : "listening"
        : session && !active && !pending
          ? "ended"
          : "idle";

  return (
    <section className={styles.page}>
      <div
        className={`${styles.studioHero} !border-[#c79246]/40 !bg-[linear-gradient(155deg,#fcfbf7_0%,#f4f2e8_58%,#eaf2f2_100%)] !text-[#2b3a67] !shadow-[0_14px_34px_-22px_rgba(43,58,103,0.22)] dark:!border-[#b3af8f]/24 dark:!bg-[linear-gradient(155deg,#121315_0%,#191b1e_60%,#1a2b26_100%)] dark:!text-[#f2efe6]`}
        data-voice-stage
      >
        <div className={styles.heroGlowBlue} aria-hidden="true" />
        <div className={styles.heroGlowGold} aria-hidden="true" />

        <div className={styles.heroInner}>
          <header className={styles.header}>
            <div className={styles.eyebrowRow}>
              <span className={`${styles.eyebrowPill} !border-[#c79246]/45 !bg-[#f7efe0] !text-[#5f420f] dark:!border-[#dfb169]/40 dark:!bg-[#2b251b] dark:!text-[#f0d29c]`}>
                <AssurelyMark variant="default" size={18} animated />
                <VoiceWaveIcon size={14} accent="gold" aria-hidden="true" />
                <span>TEXT-ONLY SIMULATION</span>
              </span>
              <span className={`${styles.badge} !border-[#496a81]/30 !bg-[#eaf2f2] !text-[#2b3a67] dark:!border-[#72bca9]/35 dark:!bg-[#1a2b26] dark:!text-[#e5e2d7]`}>
                {active ? "SIMULATION ACTIVE" : "NO MICROPHONE · NO AUDIO"}
              </span>
            </div>
            <h1 className="!text-[#2b3a67] dark:!text-[#f2efe6]">Preview a fictional policy dialogue.</h1>
            <p className="!text-[#496a81] dark:!text-[#b7b5aa]">
              This is a silent text simulation for a future Assurely AI voice guide. It does not open your microphone, connect audio, call Vaani, or use your case.
            </p>
          </header>

          <div className={styles.orbColumn}>
            <div className="rounded-full border border-[#c79246]/35 bg-[#191b1e]/92 p-3 opacity-90">
              <VoiceOrbGlobe state={orbState} size={104} />
            </div>
            <div className={`${styles.orbPill} !border-[#496a81]/30 !bg-[#fcfbf7] !text-[#2b3a67] dark:!border-[#b3af8f]/28 dark:!bg-[#191b1e] dark:!text-[#f2efe6]`} role="status" aria-live="polite">
              <span className={active ? styles.statusDotActive : styles.statusDot} aria-hidden="true" />
              <span>
                {active
                  ? `Simulation timer ${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`
                  : "Simulation only · no microphone or audio"}
              </span>
            </div>
          </div>
        </div>
      </div>

      <InlineAlert variant="info" appearance="soft" layout="vertical" className={styles.disclosure}>
        <InlineAlertContent>
          <InlineAlertDescription className="line-clamp-none">
            <span className={styles.disclosureInline}>
              <ShieldCheckIcon size={16} accent="navy" aria-hidden="true" />
              <span>
                I am an AI insurance guide. This prototype uses a fictional policy fixture for explanation only. It is not professional approval or a claim decision.
              </span>
            </span>
          </InlineAlertDescription>
        </InlineAlertContent>
      </InlineAlert>

      <div className={styles.grid}>
        <article className={styles.panel}>
          <div className={styles.panelHead}>
            <div>
              <span className={styles.pulse} aria-hidden="true" />
              <span>Voice session</span>
            </div>
            <span className={styles.badgeLight}>
              {active ? "SIMULATION ACTIVE" : "SIMULATION · NO AUDIO"}
            </span>
          </div>
          <h2>{active ? "Your synthetic demo is ready." : "Choose a demo language."}</h2>
          <p className={styles.body}>
            English and Hindi are selectable labels only in this mock. Actual speech and Hinglish quality have not been tested.
          </p>
          <div className={styles.language} aria-label="Prototype response language">
            <SegmentedControl
              value={language}
              onValueChange={(value) => setLanguage(value as Language)}
              variant="primary"
              appearance="grouped"
              size="lg"
              shape="rounded"
              className="flex w-full max-w-full flex-wrap sm:inline-flex sm:w-auto"
            >
              <SegmentedControlItem
                value="en"
                disabled={busy || active || pending || Boolean(attempt)}
                className="min-h-11 flex-1 justify-center px-2"
              >
                English
              </SegmentedControlItem>
              <SegmentedControlItem
                value="hi"
                disabled={busy || active || pending || Boolean(attempt)}
                className="min-h-11 flex-1 justify-center px-2"
              >
                Hindi
              </SegmentedControlItem>
              <SegmentedControlItem
                value="hinglish"
                disabled={busy || active || pending || Boolean(attempt)}
                className="min-h-11 flex-1 justify-center px-2"
              >
                Hinglish
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
          <p className={styles.body}>
            Starting accepts storage of this synthetic demo&apos;s session and simulated usage records. No microphone, vendor audio processing or saved conversation is authorized.
          </p>
          {pending && (
            <p className={styles.body} role="status">
              The server is recovering the same demo start. No new session is being created.
            </p>
          )}
          <div className={styles.actionRow}>
            {!active && !pending ? (
              <Button
                type="button"
                variant="primary"
                appearance="solid"
                size="lg"
                loading={pendingAction === "start"}
                disabled={busy || !entitlement?.enabled}
                onClick={() => void start()}
                className="min-h-11 h-auto max-w-full py-2"
              >
                <SparkBeaconIcon size={16} aria-hidden="true" />
                <ButtonLabel className="whitespace-normal text-center">
                  {attempt ? "Agree and retry the same demo" : "Agree and start synthetic demo"}
                </ButtonLabel>
              </Button>
            ) : (
              <Button
                type="button"
                variant="danger"
                appearance="solid"
                size="lg"
                loading={pendingAction === "end"}
                disabled={busy}
                onClick={() => void end()}
                className="min-h-11 h-auto max-w-full py-2"
              >
                <ButtonLabel className="whitespace-normal text-center">End demo</ButtonLabel>
              </Button>
            )}
            <Button
              type="button"
              variant="neutral-light"
              appearance="soft"
              size="lg"
              loading={pendingAction === "withdraw"}
              disabled={busy}
              onClick={() => void withdraw()}
              className="min-h-11 h-auto max-w-full py-2"
            >
              <ButtonLabel className="whitespace-normal text-center">Withdraw demo consent</ButtonLabel>
            </Button>
          </div>
          <p className={styles.usage}>
            {entitlement?.enabled
              ? `${entitlement.minutes_remaining} included test minutes available · ${entitlement.active_sessions} active session`
              : "No test entitlement is enabled for this account."}
          </p>
        </article>

        <article className={styles.panel}>
          <div className={styles.panelHead}>
            <div>
              <span className={styles.fixtureIcon} aria-hidden="true">
                <FileClauseIcon size={15} accent="gold" aria-hidden="true" />
              </span>
              <span>Demo fixture</span>
            </div>
            <span className={styles.synthetic}>SYNTHETIC · UNVERIFIED</span>
          </div>
          <h2>One fictional coverage term.</h2>
          <p className={styles.body}>
            The example says a 10% co-payment applies. No insurer, real document, premium or customer&apos;s policy is represented.
          </p>
          <div className={styles.promptList}>
            <Button
              variant="neutral-light"
              appearance="soft"
              size="lg"
              loading={pendingAction === "copay"}
              disabled={!active || busy}
              onClick={() => void ask("copay")}
              className="min-h-11 h-auto max-w-full justify-start py-2.5"
            >
              <ButtonLabel className="whitespace-normal text-left">Explain co-payment</ButtonLabel>
            </Button>
            <Button
              variant="neutral-light"
              appearance="soft"
              size="lg"
              loading={pendingAction === "estimate"}
              disabled={!active || busy}
              onClick={() => void ask("estimate")}
              className="min-h-11 h-auto max-w-full justify-start py-2.5"
            >
              <ButtonLabel className="whitespace-normal text-left">Show fictional math</ButtonLabel>
            </Button>
            <Button
              variant="neutral-light"
              appearance="soft"
              size="lg"
              loading={pendingAction === "agent_claim"}
              disabled={!active || busy}
              onClick={() => void ask("agent_claim")}
              className="min-h-11 h-auto max-w-full justify-start py-2.5"
            >
              <ButtonLabel className="whitespace-normal text-left">Check a sales statement</ButtonLabel>
            </Button>
            <Button
              variant="neutral-light"
              appearance="soft"
              size="lg"
              loading={pendingAction === "human_review"}
              disabled={!active || busy}
              onClick={() => void ask("human_review")}
              className="min-h-11 h-auto max-w-full justify-start py-2.5"
            >
              <ButtonLabel className="whitespace-normal text-left">Ask for human review</ButtonLabel>
            </Button>
          </div>
          {answer && (
            <div className={styles.answer} aria-live="polite">
              <p>{answer.answer}</p>
              <small>Source: {answer.source} · synthetic fixture · not verified</small>
            </div>
          )}
          {session && (
            <p className={styles.usage}>
              Session state: {session.state} · simulated use: {session.consumed_seconds}s · reserved: {session.reserved_seconds}s
            </p>
          )}
        </article>
      </div>

      {notice && (
        <div className={styles.noticeWrap}>
          <InlineAlert variant="warning" appearance="soft" role="alert">
            <InlineAlertContent>
              <InlineAlertDescription>{notice}</InlineAlertDescription>
            </InlineAlertContent>
          </InlineAlert>
        </div>
      )}

      <footer className={styles.footerRow}>
        <p className={styles.footer}>
          No call audio, transcript, summary, payment or human-review request is created by this prototype. Held customer reports remain inaccessible here.
        </p>
        <a
          href={GITHUB_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.githubLink}
        >
          <GithubIcon size={14} aria-hidden="true" />
          <span>Contribute on GitHub</span>
        </a>
      </footer>
    </section>
  );
}
