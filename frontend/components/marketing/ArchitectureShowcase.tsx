"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from "motion/react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  CompareIcon,
  FileClauseIcon,
  LayersIcon,
  LockIcon,
  RefreshIcon,
  SearchLensIcon,
  ShieldCheckIcon,
} from "@/components/brand/AssurelyIcons";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import type { CoveragePhase } from "./CoverageObservatory";
import CoverageScene, { type SceneStatus } from "./CoverageScene";
import styles from "./ArchitectureShowcase.module.css";

interface OrbitNode {
  id: string;
  label: string;
  role: string;
  detail: string;
  file: string;
  angleDeg: number;
  tone: "navy" | "teal" | "gold";
}

const HOUSE_CHAPTERS = {
  uncertainty: {
    short: "Problem",
    num: "01",
    heading: "A promise isn’t the whole picture.",
    text: "The residence represents real life. Fragmented glass panels and scattered clause dossiers show what a short policy summary can leave unanswered.",
    details: [
      "Key terms split across wording, schedule & CIS",
      "Sub-limits and deductions hidden beyond brochures",
      "Questions left outside the sales summary",
    ],
    insight: "What does ‘covered’ actually mean for your household?",
  },
  questions: {
    short: "Inspect",
    num: "02",
    heading: "Make every clause visible.",
    text: "The protective shields separate overhead and the dossiers align forward so room limits, waiting clocks, and cost sharing can be examined one by one.",
    details: [
      "Verify room-category & linked deduction wording",
      "Separate initial, specific-ailment & PED clocks",
      "Keep unverified figures visibly open",
    ],
    insight: "Which exact clause answers each question?",
  },
  clarity: {
    short: "Clarity",
    num: "03",
    heading: "Verified cover — open gaps stay visible.",
    text: "Five glass shields settle cleanly around the residence and the dossiers lock in order. The amber panel remains open until its source and date are checked.",
    details: [
      "Need-fit framing rather than promotional labels",
      "Every released claim linked to its source page",
      "Uncertain wording held for human advisor review",
    ],
    insight: "A clearer explanation, with its evidence right beside it.",
  },
} as const;

const ORBIT_NODES: readonly OrbitNode[] = [
  {
    id: "groq",
    label: "Groq",
    role: "Fast turn & intent step",
    detail: "Handles low-latency conversational classification and structured draft turns inside the fallback chain.",
    file: "Fast turn model adapter",
    angleDeg: 0,
    tone: "teal",
  },
  {
    id: "gemini",
    label: "Gemini Flash",
    role: "Long-context clause review",
    detail: "Checks longer policy passages during verification and assists compliance review without inventing figures.",
    file: "Long-context review adapter",
    angleDeg: 54,
    tone: "navy",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    role: "Rate-limit fallback",
    detail: "Provides resilient backup inside the fallback chain when primary providers hit transient rate limits.",
    file: "Resilient fallback adapter",
    angleDeg: 126,
    tone: "navy",
  },
  {
    id: "chroma",
    label: "Chroma Vector",
    role: "Clause wording retrieval",
    detail: "Retrieves relevant policy-clause wording passages only — never used for single-answer limits or premiums.",
    file: "Clause wording index",
    angleDeg: 180,
    tone: "teal",
  },
  {
    id: "policy-terms",
    label: "Verified Policy Terms",
    role: "Deterministic facts",
    detail: "Stores exact eligibility, exclusions, limits, and waiting clocks in PostgreSQL so figures stay exact.",
    file: "Verified terms database",
    angleDeg: 228,
    tone: "gold",
  },
  {
    id: "guardrail",
    label: "Stage 4 Guardrail",
    role: "Compliance approval gate",
    detail: "Approves or holds generated output while escalation gates delivery — keeping every claim source-cited.",
    file: "Compliance approval gate",
    angleDeg: 312,
    tone: "gold",
  },
];

const AUDIT_PILLARS = [
  {
    num: "01",
    title: "The document",
    detail: "Your issued policy wording and personal schedule — never a brochure summary.",
    icon: FileClauseIcon,
  },
  {
    num: "02",
    title: "The clause",
    detail: "The exact passage linked beside every explanation so you can verify it yourself.",
    icon: SearchLensIcon,
  },
  {
    num: "03",
    title: "The verification date",
    detail: "When each source was checked, or explicitly marked unverified until reviewed.",
    icon: ClockIcon,
  },
] as const;

export default function ArchitectureShowcase() {
  const [view, setView] = useState<"house" | "orbit" | "reveal">("house");
  const [phase, setPhase] = useState<CoveragePhase>("uncertainty");
  const [rotation, setRotation] = useState(0);
  const [instant, setInstant] = useState(false);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);
  const [sceneStatus, setSceneStatus] = useState<SceneStatus>("loading");
  const [selectedId, setSelectedId] = useState<string>("policy-terms");
  const [stage, setStage] = useState<"revealed" | "intro">("revealed");
  const replayTimerRef = useRef<number | null>(null);
  const reduceMotion = useReducedMotion();

  const chapter = HOUSE_CHAPTERS[phase];
  const selected = ORBIT_NODES.find((node) => node.id === selectedId) ?? ORBIT_NODES[0];

  useEffect(() => {
    return () => {
      if (replayTimerRef.current !== null) {
        window.clearTimeout(replayTimerRef.current);
      }
    };
  }, []);

  function replayReveal() {
    if (replayTimerRef.current !== null) {
      window.clearTimeout(replayTimerRef.current);
      replayTimerRef.current = null;
    }
    if (reduceMotion) {
      setStage("revealed");
      return;
    }
    setStage("intro");
    replayTimerRef.current = window.setTimeout(() => {
      setStage("revealed");
      replayTimerRef.current = null;
    }, 720);
  }

  function moveTabFocus<T extends string>(
    event: React.KeyboardEvent<HTMLDivElement>,
    keys: readonly T[],
    activeKey: T,
    onSelect: (next: T) => void
  ) {
    const idx = keys.indexOf(activeKey);
    if (idx < 0) return;
    let nextIdx = idx;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % keys.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + keys.length) % keys.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = keys.length - 1;
    else return;
    event.preventDefault();
    onSelect(keys[nextIdx]);
    const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs[nextIdx]?.focus();
  }

  const VIEW_TABS: readonly { id: "house" | "orbit" | "reveal"; label: string }[] = [
    { id: "house", label: "3D House" },
    { id: "orbit", label: "Pipeline orbit" },
    { id: "reveal", label: "Workspace preview" },
  ];
  const CHAPTER_KEYS = Object.keys(HOUSE_CHAPTERS) as CoveragePhase[];
  const pillTransition =
    instant || reduceMotion
      ? { duration: 0 }
      : { type: "spring" as const, duration: 0.3, bounce: 0 };
  const panelTransition = {
    duration: instant || reduceMotion ? 0 : 0.18,
    ease: [0.23, 1, 0.32, 1] as const,
  };
  const inspectorTransition = {
    duration: reduceMotion ? 0 : 0.18,
    ease: [0.23, 1, 0.32, 1] as const,
  };

  return (
    <MotionConfig reducedMotion="user">
    <section
      className={styles.band}
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
    >
      <div className={styles.inner}>
        <div className={styles.headerRow}>
          <div className={styles.headCopy}>
            <p className={styles.eyebrow}>
              <span aria-hidden="true" />
              The Cover Observatory
            </p>
            <h2 className={styles.title} id="how-it-works-heading">
              Your life is real. <em>Your cover</em> should be clear.
            </h2>
            <p className={styles.lede}>
              Drag the HD 3D residence 360° to watch policy shields separate and align — or switch views to inspect Assurely&apos;s real deterministic pipeline.
            </p>
          </div>

          <div
            className={styles.modeSwitch}
            role="tablist"
            aria-label="Observatory view"
            onKeyDown={(event) => {
              setInstant(true);
              moveTabFocus(
                event,
                VIEW_TABS.map((t) => t.id),
                view,
                setView
              );
            }}
            onPointerDown={() => setInstant(false)}
          >
            {VIEW_TABS.map((tab) => {
              const active = view === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`observatory-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`observatory-panel-${tab.id}`}
                  tabIndex={active ? 0 : -1}
                  className={`${styles.switchBtn} relative isolate`}
                  onClick={() => setView(tab.id)}
                >
                  {active ? (
                    <motion.span
                      layoutId="obs-view-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-full bg-[#F7EFE0]"
                      transition={pillTransition}
                    />
                  ) : null}
                  <span className={`relative z-10 ${active ? "text-[#161411]" : "text-[#C9C3B5]"}`}>
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className={styles.stagePanel}>
          <AnimatePresence mode="wait" initial={false}>
          {view === "house" ? (
            <motion.div
              key="house"
              id="observatory-panel-house"
              className={styles.houseGrid}
              role="tabpanel"
              aria-labelledby="observatory-tab-house"
              tabIndex={0}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(6px)" }}
              animate={reduceMotion ? { opacity: 1 } : { opacity: 1, transform: "translateY(0px)" }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(6px)" }}
              transition={panelTransition}
            >
              <div className={styles.houseStageCol}>
                <div className={styles.houseCaptionRow}>
                  <span className={styles.houseCaption}>
                    <span className={styles.captionLine} aria-hidden="true" />
                    A home · A policy · The space between
                  </span>
                  <span className={styles.illustrationTag}>Illustration only</span>
                </div>

                <CoverageScene
                  phase={phase}
                  rotation={rotation}
                  instant={instant}
                  autoOrbit={autoOrbit}
                  resetSignal={resetSignal}
                  onRotationChange={setRotation}
                  onStatusChange={setSceneStatus}
                />

                <div className={styles.houseToolbar}>
                  <span className={styles.toolbarHint}>
                    {sceneStatus === "ready"
                      ? "Drag 360° with mouse or touch · Scroll stays free"
                      : sceneStatus === "fallback"
                        ? "3D unavailable in this browser · Explore chapters"
                        : "Loading procedural PBR materials & shadows…"}
                  </span>

                  <div className={styles.toolbarActions}>
                    <button
                      type="button"
                      className={styles.toolBtn}
                      disabled={sceneStatus !== "ready"}
                      aria-pressed={!autoOrbit}
                      onClick={() => setAutoOrbit((prev) => !prev)}
                    >
                      {autoOrbit ? "Pause orbit" : "Play orbit"}
                    </button>
                    <button
                      type="button"
                      className={styles.toolIconBtn}
                      disabled={sceneStatus !== "ready"}
                      aria-label="Rotate residence left"
                      onClick={() => {
                        setAutoOrbit(false);
                        setRotation((v) => v - 0.45);
                      }}
                    >
                      <ArrowLeftIcon size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={styles.toolIconBtn}
                      disabled={sceneStatus !== "ready"}
                      aria-label="Reset 3D camera"
                      onClick={() => {
                        setAutoOrbit(true);
                        setRotation(0);
                        setResetSignal((s) => s + 1);
                      }}
                    >
                      <CompareIcon size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={styles.toolIconBtn}
                      disabled={sceneStatus !== "ready"}
                      aria-label="Rotate residence right"
                      onClick={() => {
                        setAutoOrbit(false);
                        setRotation((v) => v + 0.45);
                      }}
                    >
                      <ArrowRightIcon size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              <div className={styles.houseStoryCol}>
                <div
                  className={styles.chapterSwitch}
                  role="tablist"
                  aria-label="House story chapters"
                  onKeyDown={(event) => {
                    setInstant(true);
                    moveTabFocus(event, CHAPTER_KEYS, phase, setPhase);
                  }}
                  onPointerDown={() => setInstant(false)}
                >
                  {CHAPTER_KEYS.map((key) => {
                    const active = key === phase;
                    return (
                      <button
                        key={key}
                        id={`house-chapter-tab-${key}`}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-controls="house-chapter-panel"
                        tabIndex={active ? 0 : -1}
                        className={`${styles.chapterBtn} relative isolate`}
                        onClick={() => setPhase(key)}
                      >
                        {active ? (
                          <motion.span
                            layoutId="obs-chapter-pill"
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 rounded-full bg-[#DFB169]"
                            transition={pillTransition}
                          />
                        ) : null}
                        <span className={`relative z-10 ${active ? "text-[#161411]" : "text-[#C9C3B5]"}`}>
                          {HOUSE_CHAPTERS[key].short}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div
                  id="house-chapter-panel"
                  role="tabpanel"
                  aria-labelledby={`house-chapter-tab-${phase}`}
                  className={styles.chapterBody}
                  aria-live="polite"
                >
                  <span className={styles.roleTag}>Chapter / {chapter.num}</span>
                  <h3 className={styles.inspectorTitle}>{chapter.heading}</h3>
                  <p className={styles.inspectorDetail}>{chapter.text}</p>
                  <ul className={styles.chapterList}>
                    {chapter.details.map((line, i) => (
                      <li key={line}>
                        <span>{String(i + 1).padStart(2, "0")}</span>
                        {line}
                      </li>
                    ))}
                  </ul>
                  <p className={styles.chapterInsight}>
                    <SearchLensIcon size={15} accent="gold" aria-hidden="true" />
                    <span>{chapter.insight}</span>
                  </p>
                </div>

                <div className={styles.houseLegend}>
                  <span>
                    <i className={styles.legendGold} aria-hidden="true" />
                    Open gold panel: review needed
                  </span>
                  <span>
                    <i className={styles.legendTeal} aria-hidden="true" />
                    Teal canopy: policy clauses
                  </span>
                </div>

                <Link href="/how-it-works" className={styles.walkthroughLink}>
                  See the 4-stage walkthrough
                  <ArrowRightIcon size={15} aria-hidden="true" />
                </Link>
              </div>
            </motion.div>
          ) : view === "orbit" ? (
            <motion.div
              key="orbit"
              id="observatory-panel-orbit"
              className={styles.orbitGrid}
              role="tabpanel"
              aria-labelledby="observatory-tab-orbit"
              tabIndex={0}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(6px)" }}
              animate={reduceMotion ? { opacity: 1 } : { opacity: 1, transform: "translateY(0px)" }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(6px)" }}
              transition={panelTransition}
            >
              <div className={styles.orbitCanvas} aria-label="Assurely architecture orbit">
                <div className={styles.ringOuter} aria-hidden="true" />
                <div className={styles.ringInner} aria-hidden="true" />

                <div className={styles.hub}>
                  <AssurelyMark size={28} variant="light" animated />
                  <strong>Assurely Core</strong>
                  <span>LangGraph · Code</span>
                </div>

                {ORBIT_NODES.map((node) => {
                  const active = node.id === selectedId;
                  const rad = (node.angleDeg * Math.PI) / 180;
                  const x = Math.cos(rad) * 195;
                  const y = Math.sin(rad) * 124;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      className={`${styles.node} ${styles[`node_${node.tone}`]} ${active ? styles.nodeActive : ""}`}
                      style={
                        {
                          "--tx": `${Math.round(x)}px`,
                          "--ty": `${Math.round(y)}px`,
                        } as React.CSSProperties
                      }
                      aria-pressed={active}
                      onClick={() => setSelectedId(node.id)}
                    >
                      {active && !reduceMotion ? (
                        <motion.span
                          aria-hidden="true"
                          className="pointer-events-none absolute -inset-1.5 rounded-full border border-[#DFB169] max-[980px]:hidden"
                          initial={{ opacity: 0.55, transform: "scale(1)" }}
                          animate={{
                            opacity: [0.55, 0.12, 0.55],
                            transform: ["scale(1)", "scale(1.08)", "scale(1)"],
                          }}
                          transition={{
                            duration: 2.4,
                            repeat: Infinity,
                            ease: "easeInOut",
                          }}
                        />
                      ) : null}
                      <span className="relative z-10">{node.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className={styles.inspector} aria-live="polite">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={selected.id}
                    className="flex flex-col gap-3.5"
                    initial={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(6px)" }}
                    animate={reduceMotion ? { opacity: 1 } : { opacity: 1, transform: "translateY(0px)" }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(6px)" }}
                    transition={inspectorTransition}
                  >
                    <span className={styles.roleTag}>
                      <LayersIcon size={13} aria-hidden="true" />
                      {selected.role}
                    </span>
                    <h3 className={styles.inspectorTitle}>{selected.label}</h3>
                    <p className={styles.inspectorDetail}>{selected.detail}</p>
                    <div className={styles.moduleLine}>
                      <span>System component</span>
                      <span>{selected.file}</span>
                    </div>
                    <ul className={styles.guardNotes}>
                      <li>
                        <LockIcon size={14} aria-hidden="true" />
                        <span>Explicit consent required before PDFs or health details are processed.</span>
                      </li>
                      <li>
                        <ShieldCheckIcon size={14} aria-hidden="true" />
                        <span>Escalation gates delivery while keeping the evidence report intact.</span>
                      </li>
                    </ul>
                    <Link href="/how-it-works" className={styles.walkthroughLink}>
                      See the 4-stage walkthrough
                      <ArrowRightIcon size={15} aria-hidden="true" />
                    </Link>
                  </motion.div>
                </AnimatePresence>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="reveal"
              id="observatory-panel-reveal"
              className={styles.revealFrame}
              data-stage={stage}
              role="tabpanel"
              aria-labelledby="observatory-tab-reveal"
              tabIndex={0}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(6px)" }}
              animate={reduceMotion ? { opacity: 1 } : { opacity: 1, transform: "translateY(0px)" }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(6px)" }}
              transition={panelTransition}
            >
              <div className={styles.revealBar}>
                <span className={styles.revealLabel}>assurely · private policy workspace (preview)</span>
                <button type="button" className={styles.replayBtn} onClick={replayReveal}>
                  <RefreshIcon size={13} aria-hidden="true" />
                  Replay reveal
                </button>
              </div>

              <div className={styles.revealBody}>
                <div className={styles.revealSplash} aria-hidden={stage === "revealed"}>
                  <div className={styles.splashMark}>
                    <AssurelyMark size={40} variant="light" animated />
                  </div>
                  <span>Assurely</span>
                </div>

                <div className={styles.revealApp}>
                  <div className={styles.revealRail}>
                    <div className={styles.railItemActive}>
                      <FileClauseIcon size={14} aria-hidden="true" />
                      <span>Room-rent wording</span>
                    </div>
                    <div className={styles.railItem}>
                      <SearchLensIcon size={14} aria-hidden="true" />
                      <span>Ask a question</span>
                    </div>
                    <div className={styles.railItem}>
                      <ShieldCheckIcon size={14} aria-hidden="true" />
                      <span>Audit trail</span>
                    </div>
                  </div>
                  <div className={styles.revealContent}>
                    <span className={styles.previewBadge}>
                      <CheckIcon size={12} aria-hidden="true" />
                      Deterministic check · Example preview
                    </span>
                    <h3 className={styles.previewHeading}>
                      Does room choice change linked hospital charges?
                    </h3>
                    <p className={styles.previewText}>
                      Check the room-category clause and any proportionate-deduction wording on your issued schedule before confirming coverage.
                    </p>
                    <div className={styles.previewFoot}>
                      <span>Source: Sample wording (not uploaded)</span>
                      <span>Status: Held until verified</span>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
          </AnimatePresence>
        </div>

        <div className={styles.auditRow} id="trust" aria-label="The audit trail">
          {AUDIT_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div key={pillar.num} className={styles.auditItem}>
                <div className={styles.auditMeta}>
                  <span>{pillar.num}</span>
                  <Icon size={16} accent="gold" aria-hidden="true" />
                </div>
                <h3>{pillar.title}</h3>
                <p>{pillar.detail}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
    </MotionConfig>
  );
}
