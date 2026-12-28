import type { Metadata } from "next";
import Link from "next/link";
import SectionContainer from "@/components/ui/SectionContainer";
import StructuredData from "@/components/seo/StructuredData";
import AssurelyMark from "@/components/brand/AssurelyMark";
import { HandUnderline } from "@/components/ui/EditorialText";
import { AgentStepTrace, type AgentTraceStep } from "@/components/ui/AffectUI";
import {
  AdvisorIcon,
  ArrowRightIcon,
  ChatIcon,
  FileClauseIcon,
  GithubIcon,
  SearchLensIcon,
} from "@/components/brand/AssurelyIcons";
import {
  buildBreadcrumbJsonLd,
  buildHowToJsonLd,
  buildPageMetadata,
  canonicalUrl,
} from "@/lib/seo";
import { GITHUB_URL } from "@/lib/site-config";

const HOW_IT_WORKS_DESCRIPTION =
  "Follow one fictional health insurance question from evidence lookup to answer check and advisor review inside Assurely.";

const walkthrough = [
  {
    id: "question",
    stage: "01 · Question",
    name: "Start with one plain-language question",
    text: "Fictional example: “Is my planned knee procedure covered after 12 months on this policy?” You ask in everyday language — no clause numbers required.",
    status: "Example scenario",
    traceStatus: "done" as const,
    Icon: ChatIcon,
  },
  {
    id: "evidence",
    stage: "02 · Evidence",
    name: "Locate the exact wording and schedule dates",
    text: "Assurely looks for the specific-ailment waiting-period clause, the member’s verified coverage start date, and any portability continuity endorsement inside your uploaded PDFs.",
    status: "Source & date required",
    traceStatus: "active" as const,
    Icon: SearchLensIcon,
  },
  {
    id: "answer",
    stage: "03 · Answer",
    name: "Compute deterministically — or hold when incomplete",
    text: "If the schedule date is missing or two clauses conflict, the answer stays explicitly held with what is missing instead of guessing an eligibility date.",
    status: "Needs input / held",
    traceStatus: "held" as const,
    Icon: FileClauseIcon,
  },
  {
    id: "review",
    stage: "04 · Review",
    name: "Confirm independently when judgement is required",
    text: "An authorized advisor reviews the exact report, source citations, and scenario before any held answer is released.",
    status: "Human review gate",
    traceStatus: "pending" as const,
    Icon: AdvisorIcon,
  },
] as const;

export const metadata: Metadata = buildPageMetadata({
  title: "How It Works",
  description: HOW_IT_WORKS_DESCRIPTION,
  path: "/how-it-works",
});

export default function HowItWorksPage() {
  const traceSteps: AgentTraceStep[] = walkthrough.map(({ id, stage, name, text, status, traceStatus, Icon }) => ({
    id,
    stage,
    title: name,
    detail: text,
    meta: status,
    status: traceStatus,
    icon: <Icon size={14} />,
  }));

  return (
    <>
      <StructuredData
        id="assurely-how-it-works-schema"
        data={[
          buildBreadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "How it works", path: "/how-it-works" },
          ]),
          buildHowToJsonLd(
            "How Assurely clarifies health insurance policies",
            HOW_IT_WORKS_DESCRIPTION,
            walkthrough.map((item) => ({
              name: item.name,
              text: item.text,
              url: canonicalUrl("/how-it-works"),
            }))
          ),
        ]}
      />
      <SectionContainer className="py-12 lg:py-20">
        <div className="max-w-2xl">
          <div className="mb-5 inline-flex items-center gap-2.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
            <AssurelyMark size={18} animated={false} />
            <span>One question, start to finish</span>
          </div>
          <h1 className="font-display text-4xl tracking-tight text-[var(--ink)] sm:text-5xl lg:text-6xl">
            How <HandUnderline tone="gold">Assurely</HandUnderline> works
          </h1>
          <p className="mt-4 max-w-[62ch] text-base leading-relaxed text-[var(--ink-muted)]">
            Follow one fictional question through evidence lookup, answer verification, and human
            review — so you can see exactly what happens before you upload your own policy.
          </p>
        </div>

        <div className="mt-10 max-w-3xl">
          <AgentStepTrace steps={traceSteps} ariaLabel="Assurely agent workflow trace" />
        </div>

        <div className="mt-10 flex flex-wrap items-center gap-3">
          <Link
            href="/#policy-decoder"
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#2B3A67] px-6 py-2.5 text-sm font-semibold text-[#F7EFE0] transition-colors hover:bg-[#1F2B4E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#66999B]"
          >
            <span>Try the fictional sample</span>
            <ArrowRightIcon size={16} accent="gold" />
          </Link>
          <Link
            href="/workspace"
            prefetch={false}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[#C79246] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#66999B]"
          >
            <span>Open private workspace</span>
          </Link>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 px-3 py-2 text-sm font-medium text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
          >
            <GithubIcon size={16} />
            <span>Contribute on GitHub</span>
          </a>
        </div>
      </SectionContainer>
    </>
  );
}
