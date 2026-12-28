"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  CheckIcon,
  FileClauseIcon,
  LayersIcon,
  LockIcon,
  RefreshIcon,
  SearchLensIcon,
  ShieldCheckIcon,
  SparkBeaconIcon,
} from "@/components/brand/AssurelyIcons";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import styles from "./AffectIllustrations.module.css";

/* ── 1. ScreenReveal — Interactive product-film reveal for hero ───────────── */
export function ScreenReveal() {
  const [stage, setStage] = useState<"revealed" | "intro">("revealed");

  function replay() {
    setStage("intro");
    window.setTimeout(() => setStage("revealed"), 850);
  }

  return (
    <div className={styles.revealShell} data-stage={stage}>
      <div className={styles.revealChrome}>
        <div className={styles.revealDots} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <span className={styles.revealAddress}>assurely · private policy workspace (preview)</span>
        <button type="button" className={styles.revealReplay} onClick={replay}>
          <RefreshIcon size={13} aria-hidden="true" />
          Replay reveal
        </button>
      </div>

      <div className={styles.revealStage}>
        <div className={styles.revealLogoLayer} aria-hidden={stage === "revealed"}>
          <div className={styles.revealEmblemRing}>
            <AssurelyMark size={42} variant="light" animated />
          </div>
          <span className={styles.revealWordmark}>Assurely</span>
        </div>

        <div className={styles.revealAppLayer}>
          <div className={styles.revealSidebar}>
            <div className={styles.revealSideHead}>
              <AssurelyMark size={16} animated={false} />
              <span>Workspace</span>
            </div>
            <div className={styles.revealSideItemActive}>
              <FileClauseIcon size={13} aria-hidden="true" />
              <span>Room-rent wording</span>
            </div>
            <div className={styles.revealSideItem}>
              <SearchLensIcon size={13} aria-hidden="true" />
              <span>Ask a question</span>
            </div>
            <div className={styles.revealSideItem}>
              <ShieldCheckIcon size={13} aria-hidden="true" />
              <span>Audit trail</span>
            </div>
          </div>

          <div className={styles.revealMain}>
            <div className={styles.revealCard}>
              <span className={styles.revealBadge}>
                <CheckIcon size={11} aria-hidden="true" />
                Deterministic check · Example preview
              </span>
              <p className={styles.revealCardTitle}>
                Does room choice change linked hospital charges?
              </p>
              <p className={styles.revealCardBody}>
                Verify the room-category definition and proportionate-deduction clause in your issued wording before drawing any conclusion.
              </p>
              <div className={styles.revealMetaRow}>
                <span>Source: Sample wording (not uploaded)</span>
                <span>Status: Held until verified</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── 2. ModelOrbit — Real Assurely architecture orbiting central hub ──────── */
interface OrbitNode {
  id: string;
  label: string;
  role: string;
  detail: string;
  file: string;
  angleDeg: number;
  tone: "navy" | "teal" | "gold";
}

const ORBIT_NODES: readonly OrbitNode[] = [
  {
    id: "groq",
    label: "Groq",
    role: "Fast turn & intent step",
    detail: "Handles low-latency conversational classification and structured draft turns inside the fallback chain.",
    file: "backend/app/llm/providers.py",
    angleDeg: 0,
    tone: "teal",
  },
  {
    id: "gemini",
    label: "Gemini Flash",
    role: "Long-context clause review",
    detail: "Checks longer policy passages during compare_verify and assists compliance review without inventing figures.",
    file: "backend/app/llm/providers.py",
    angleDeg: 50,
    tone: "navy",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    role: "Rate-limit fallback",
    detail: "Provides resilient backup inside fallback_chain when primary providers hit transient rate limits.",
    file: "backend/app/llm/fallback_chain.py",
    angleDeg: 130,
    tone: "navy",
  },
  {
    id: "chroma",
    label: "Chroma Vector",
    role: "Clause wording retrieval",
    detail: "Retrieves relevant policy-clause wording passages only — never used for single-answer limits or premiums.",
    file: "backend/app/rag/vector_store.py",
    angleDeg: 180,
    tone: "teal",
  },
  {
    id: "policy-terms",
    label: "policy_terms SQL",
    role: "Deterministic facts",
    detail: "Stores exact eligibility, exclusions, limits, and waiting clocks in PostgreSQL so numbers stay exact.",
    file: "backend/app/policy_assistant/",
    angleDeg: 226,
    tone: "gold",
  },
  {
    id: "guardrail",
    label: "Stage 4 Guardrail",
    role: "Compliance approval gate",
    detail: "Approves or holds generated output while escalation gates delivery — keeping every claim source-cited.",
    file: "backend/app/graph/nodes/guardrail.py",
    angleDeg: 314,
    tone: "gold",
  },
];

export function ModelOrbit() {
  const [selectedId, setSelectedId] = useState<string>(ORBIT_NODES[4].id);
  const selected = ORBIT_NODES.find((node) => node.id === selectedId) ?? ORBIT_NODES[0];

  return (
    <section className={styles.orbitSection} aria-labelledby="model-orbit-heading">
      <div className={styles.orbitHeader}>
        <p className={styles.kicker}>
          <span aria-hidden="true" />
          UNDER THE HOOD
        </p>
        <h2 id="model-orbit-heading" className={styles.sectionTitle}>
          Deterministic core. <em>Cited</em> models around it.
        </h2>
        <p className={styles.sectionLede}>
          Select any node in Assurely&apos;s actual pipeline to see what it reads — routing between LangGraph nodes stays deterministic code, never an LLM guess.
        </p>
      </div>

      <div className={styles.orbitGrid}>
        <div className={styles.orbitCanvas} aria-label="Assurely architecture orbit">
          <div className={styles.orbitRingOuter} aria-hidden="true" />
          <div className={styles.orbitRingInner} aria-hidden="true" />

          <div className={styles.orbitHub}>
            <AssurelyMark size={30} variant="light" animated />
            <span>Assurely Core</span>
            <small>LangGraph · Deterministic</small>
          </div>

          {ORBIT_NODES.map((node) => {
            const active = node.id === selectedId;
            return (
              <button
                key={node.id}
                type="button"
                className={`${styles.orbitNode} ${styles[`node_${node.tone}`]} ${active ? styles.orbitNodeActive : ""}`}
                style={{ "--angle": `${node.angleDeg}deg` } as React.CSSProperties}
                onClick={() => setSelectedId(node.id)}
                aria-pressed={active}
              >
                <span className={styles.orbitNodeLabel}>{node.label}</span>
              </button>
            );
          })}
        </div>

        <aside className={styles.orbitInspector} aria-live="polite">
          <span className={styles.inspectorBadge}>
            <LayersIcon size={13} aria-hidden="true" />
            {selected.role}
          </span>
          <h3 className={styles.inspectorTitle}>{selected.label}</h3>
          <p className={styles.inspectorDetail}>{selected.detail}</p>
          <div className={styles.inspectorMeta}>
            <span>Module</span>
            <code>{selected.file}</code>
          </div>
          <div className={styles.inspectorList}>
            <div>
              <LockIcon size={14} aria-hidden="true" />
              <span>Explicit consent before health details or PDFs are processed.</span>
            </div>
            <div>
              <ShieldCheckIcon size={14} aria-hidden="true" />
              <span>Single-answer numbers come from table lookups, never RAG guesses.</span>
            </div>
          </div>
          <Link href="/how-it-works" className={styles.inspectorLink}>
            Walk through the 4-stage pipeline
            <ArrowRightIcon size={15} aria-hidden="true" />
          </Link>
        </aside>
      </div>
    </section>
  );
}

/* ── 3. HouseholdScenarioWall — Affect UI Testimonial Wall layout (honest) ── */
const SCENARIOS = [
  {
    id: "room-rent",
    tag: "Hospitalization",
    quote: "“The hospital room was slightly above the plan category — will proportionate deduction also scale the surgeon fee?”",
    resolution: "Checked room-category wording + proportionate deduction clause before confirming.",
    href: "/guides/room-rent-deduction",
    linkLabel: "Room-rent guide",
  },
  {
    id: "parents-ped",
    tag: "Family renewal",
    quote: "“Our parents had a condition declared two renewals ago — does the waiting period start from the original date or the sum-insured increase?”",
    resolution: "Separated base cover inception date from enhanced sum-insured waiting clocks.",
    href: "/guides/waiting-periods",
    linkLabel: "Waiting periods guide",
  },
  {
    id: "copay-zone",
    tag: "City upgrade",
    quote: "“The policy was bought in a smaller city, and the planned surgery is in a metro hospital. Does a zone co-payment apply?”",
    resolution: "Verified zone definition and mandatory vs voluntary co-pay wording on the schedule.",
    href: "/guides/co-payment",
    linkLabel: "Co-payment guide",
  },
  {
    id: "portability",
    tag: "Switching insurers",
    quote: "“We want to port before renewal. Will every accrued waiting-period credit carry over automatically?”",
    resolution: "Tracked written continuity-credit endorsement separately from pending underwriting.",
    href: "/guides/portability",
    linkLabel: "Portability guide",
  },
  {
    id: "daycare",
    tag: "Planned procedure",
    quote: "“Is this short procedure covered without 24-hour admission, and where is that exact exclusion listed?”",
    resolution: "Matched treatment wording directly against day-care list and general exclusions.",
    href: "/workspace",
    linkLabel: "Check in workspace",
  },
  {
    id: "advisor-hold",
    tag: "Human review",
    quote: "“Two clauses in the Customer Information Sheet and full wording look different — can an advisor verify before I decide?”",
    resolution: "Held unverified answer until an independent human reviewer records a signed decision.",
    href: "/how-it-works",
    linkLabel: "How review works",
  },
] as const;

export function HouseholdScenarioWall() {
  return (
    <section className={styles.wallSection} aria-labelledby="scenarios-wall-heading">
      <div className={styles.wallHeader}>
        <p className={styles.kicker}>
          <span aria-hidden="true" />
          REAL QUESTIONS, CLEAR TRAILS
        </p>
        <h2 id="scenarios-wall-heading" className={styles.sectionTitle}>
          Household scenarios <em>worth checking.</em>
        </h2>
        <p className={styles.sectionLede}>
          Illustrative situations Indian families commonly face — not customer testimonials or insurer reviews. Open any card to see the exact clause to inspect.
        </p>
      </div>

      <div className={styles.wallGrid}>
        {SCENARIOS.map((item) => (
          <article key={item.id} className={styles.wallCard}>
            <span className={styles.wallTag}>
              <SparkBeaconIcon size={12} accent="gold" aria-hidden="true" />
              {item.tag}
            </span>
            <blockquote className={styles.wallQuote}>{item.quote}</blockquote>
            <p className={styles.wallResolution}>{item.resolution}</p>
            <div className={styles.wallFoot}>
              <span className={styles.wallNote}>Illustrative scenario</span>
              <Link href={item.href} prefetch={false} className={styles.wallLink}>
                {item.linkLabel}
                <ArrowRightIcon size={13} aria-hidden="true" />
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
