"use client";

import Link from "next/link";
import {
  ArrowRightIcon,
  AssurelyIcon,
  ExternalLinkIcon,
  FileClauseIcon,
  GithubIcon,
  SearchLensIcon,
  SparkBeaconIcon,
  type AssurelyIconName,
} from "@/components/brand/AssurelyIcons";
import { GITHUB_URL } from "@/lib/site-config";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/createui/tabs";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/createui/accordion";
import { HandLoop, HandUnderline, TextHighlight } from "@/components/ui/EditorialText";
import { POLICY_GUIDES } from "@/lib/guides";
import ArchitectureShowcase from "./ArchitectureShowcase";
import LandingMotion from "./LandingMotion";
import styles from "./LandingExperience.module.css";

const terms: { id: string; title: string; icon: AssurelyIconName; question: string; intro: string; checks: string[] }[] = [
  { id: "room", title: "Room rent", icon: "heart", question: "What happens if I choose a different room?", intro: "Start with the room-category clause. Then follow any linked conditions before drawing a conclusion.", checks: ["Allowed room categories", "Any daily limit", "Related deduction clauses"] },
  { id: "waiting", title: "Waiting periods", icon: "clock", question: "When would each part of my cover begin?", intro: "Look for separate clauses rather than assuming that every benefit starts on the same date.", checks: ["Initial waiting-period wording", "Specific-condition clauses", "Declared-condition requirements"] },
  { id: "copay", title: "Co-payment", icon: "compare", question: "What share would I need to pay?", intro: "Ask which situations trigger a co-payment and where the calculation is documented.", checks: ["When the clause applies", "The documented calculation", "Exceptions and conditions"] },
  { id: "sum", title: "Sum insured", icon: "shield", question: "Which limit applies to me and my family?", intro: "Check the actual policy schedule alongside the wording. Leave figures open until the evidence is available.", checks: ["Individual or shared cover", "Policy-schedule limits", "Benefit-specific conditions"] },
  { id: "daycare", title: "Day-care", icon: "file", question: "Which procedures should I check?", intro: "Find the relevant wording for the treatment in question, including its conditions and exclusions.", checks: ["Treatment-specific wording", "Admission requirements", "Applicable exclusions"] },
  { id: "conditions", title: "Existing conditions", icon: "heart", question: "How should I disclose my health history?", intro: "Keep your disclosures and application questions together. Ask for a review when the wording is unclear.", checks: ["Disclosure questions", "Relevant policy clauses", "Questions for an advisor"] },
];

const SCENARIOS = [
  {
    id: "room-rent",
    tag: "Hospitalization",
    quote: "“The room was slightly above the plan category — does deduction scale the surgeon fee too?”",
    href: "/guides/room-rent-deduction",
    linkLabel: "Room-rent guide",
  },
  {
    id: "parents-ped",
    tag: "Family renewal",
    quote: "“Our parents declared a condition two renewals ago — which date drives the waiting clock?”",
    href: "/guides/waiting-periods",
    linkLabel: "Waiting periods guide",
  },
  {
    id: "portability",
    tag: "Switching insurers",
    quote: "“If we port before renewal, does continuity credit carry over automatically in writing?”",
    href: "/guides/portability",
    linkLabel: "Portability guide",
  },
] as const;

const questions = [
  {
    title: "Can this preview verify a policy?",
    answer: "No. These interactive examples explain what to look for. No policy document is connected here, so no policy-specific answer or figure is verified.",
  },
  {
    title: "How does Assurely handle numbers, limits, and clause wording?",
    answer: "Anything with a single factual answer — eligibility, exclusions, sum-insured limits, premium figures, and effective dates — comes from deterministic policy-term lookups. Retrieval is used strictly to explain clause wording alongside a source and last-verified date.",
  },
  {
    title: "What if I need a human advisor?",
    answer: "You can identify questions that need human review inside the workspace. Escalation gates delivery of sensitive answers while keeping the full evidence report visible for advisor sign-off.",
  },
  {
    title: "Which insurance can I explore right now?",
    answer: "This release focuses on health insurance in India. Every comparison uses need-fit framing rather than promotional scores — start with your needs, then examine the policy wording and its conditions.",
  },
  {
    title: "Does signing in grant data or voice consent?",
    answer: "No. Account sign-in only opens your private workspace. Processing health details, storing policy documents, saving profiles, and enabling the voice guide each require separate explicit consent switches.",
  },
  {
    title: "Is Assurely open source? How can I contribute?",
    answer: "Yes. You can inspect the repository, open issues, or submit improvements on GitHub at github.com/mohdshubair313/assurely.",
  },
];

export default function LandingExperience() {
  return (
    <LandingMotion className={styles.landing}>
      {/* Act 2: Open editorial Policy Decoder immediately below the hero */}
      <section className={styles.decoder} id="policy-decoder" aria-labelledby="decoder-heading">
        <div className={styles.decoderHeader} data-reveal>
          <div>
            <p className={styles.kicker}>
              <span aria-hidden="true" />
              Policy decoder · Fictional sample
            </p>
            <h2 className={styles.heading} id="decoder-heading">
              Small clauses. <HandLoop tone="gold"><em>Questions</em></HandLoop> worth asking.
            </h2>
          </div>
          <p className={styles.lede}>
            Pick any term below to see the exact wording to inspect first — no sign-in needed.
          </p>
        </div>

        <Tabs defaultValue="room" size="md" activationMode="manual" className={styles.decoderTabs}>
          <TabsList aria-label="Policy details to explore" className={styles.decoderTabList}>
            {terms.map((term) => (
              <TabsTrigger
                value={term.id}
                key={term.id}
                leading={<AssurelyIcon name={term.icon} size={16} accent="sky" />}
              >
                {term.title}
              </TabsTrigger>
            ))}
          </TabsList>

          {terms.map((term, index) => (
            <TabsContent value={term.id} key={term.id}>
              <div className={styles.termContent}>
                <div className={styles.termQuestion}>
                  <p className={styles.fileNumber}>
                    Clause {String(index + 1).padStart(2, "0")} · Policy wording required
                  </p>
                  <h3>{term.question}</h3>
                  <p className={styles.termIntro}>{term.intro}</p>
                  <div className={styles.sampleActions}>
                    <Link href="/workspace" prefetch={false} className={styles.inlinePrimary}>
                      Check your own PDF
                      <ArrowRightIcon size={15} aria-hidden="true" />
                    </Link>
                    <Link href="/voice-demo" prefetch={false} className={styles.voiceInlineLink}>
                      Preview Sanjay voice guide →
                    </Link>
                  </div>
                </div>

                <div className={styles.inspection}>
                  <p className={styles.fileNumber}>What to inspect first</p>
                  <ul>
                    {term.checks.map((check, i) => (
                      <li key={check}>
                        <span>{String(i + 1).padStart(2, "0")}</span>
                        <strong>{check}</strong>
                        <SearchLensIcon size={16} accent="sky" aria-hidden="true" />
                      </li>
                    ))}
                  </ul>
                  <div className={styles.sourceState}>
                    <span>
                      <FileClauseIcon size={13} aria-hidden="true" />
                      Source: <strong>Not supplied</strong>
                    </span>
                    <span>
                      Verified: <strong>Pending upload</strong>
                    </span>
                  </div>
                </div>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </section>

      {/* Act 3: Single dramatic full-bleed dark band (Architecture Orbit + Workspace Preview + Audit Trail) */}
      <ArchitectureShowcase />

      {/* Act 4: Open editorial Clause Reading Room index (zero outer box clutter) */}
      <section className={styles.guidesSection} id="what-we-compare" aria-labelledby="guides-teaser-heading">
        <div className={styles.guidesHead} data-reveal>
          <div>
            <p className={styles.kicker}>
              <span aria-hidden="true" />
              Clause reading room
            </p>
            <h2 className={styles.heading} id="guides-teaser-heading">
              Learn the clauses <HandUnderline tone="gold"><em>before</em></HandUnderline> you need them.
            </h2>
          </div>
          <Link href="/guides" className={styles.guidesAllLink}>
            All guides
            <ArrowRightIcon size={15} aria-hidden="true" />
          </Link>
        </div>

        <div className={styles.guidesList} data-reveal>
          {POLICY_GUIDES.map((guide, index) => (
            <Link key={guide.slug} href={`/guides/${guide.slug}`} className={styles.guideRow}>
              <span className={styles.guideIndex}>{String(index + 1).padStart(2, "0")}</span>
              <div className={styles.guideRowCopy}>
                <h3>{guide.shortTitle}</h3>
                <p>{guide.summary}</p>
              </div>
              <span className={styles.guideRowMeta}>
                {guide.readTime}
                <ArrowRightIcon size={15} aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Act 5: Calm 3-column illustrative household scenarios (top rule only, no card soup) */}
      <section className={styles.scenariosSection} aria-labelledby="scenarios-heading">
        <div className={styles.scenariosHead}>
          <p className={styles.kicker}>
            <span aria-hidden="true" />
            Illustrative scenarios · Not customer reviews
          </p>
          <h2 className={styles.subHeading} id="scenarios-heading">
            Questions Indian families actually run into.
          </h2>
        </div>

        <div className={styles.scenariosGrid}>
          {SCENARIOS.map((item) => (
            <article key={item.id} className={styles.scenarioItem}>
              <span className={styles.scenarioTag}>
                <SparkBeaconIcon size={12} accent="gold" aria-hidden="true" />
                {item.tag}
              </span>
              <blockquote>{item.quote}</blockquote>
              <Link href={item.href} prefetch={false} className={styles.scenarioLink}>
                {item.linkLabel}
                <ArrowRightIcon size={13} aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      </section>

      {/* Act 6: Open two-column FAQ + Serene Closing Band */}
      <section className={styles.faq} id="faq" aria-labelledby="faq-heading">
        <div data-reveal>
          <p className={styles.kicker}>
            <span aria-hidden="true" />
            Common questions
          </p>
          <h2 className={styles.heading} id="faq-heading">
            A little more <TextHighlight tone="gold"><em>clarity.</em></TextHighlight>
          </h2>
          <p className={styles.lede}>
            How Assurely verifies evidence, respects explicit consent, and stays open source.
          </p>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className={styles.ossStrip}>
            <GithubIcon size={16} accent="gold" animated />
            <span>Contribute on GitHub</span>
            <ExternalLinkIcon size={13} aria-hidden="true" />
          </a>
        </div>

        <div className={styles.faqContent} data-reveal>
          <Accordion type="single" collapsible appearance="ghost-underline">
            {questions.map((question, i) => (
              <AccordionItem key={question.title} value={`question-${i}`}>
                <AccordionTrigger>
                  <span className={styles.faqQuestion}>
                    <span className={styles.faqNumber} aria-hidden="true">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {question.title}
                  </span>
                </AccordionTrigger>
                <AccordionContent>{question.answer}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      <section className={styles.departure} aria-labelledby="departure-heading" data-reveal>
        <div className={styles.departureInner}>
          <span className={styles.departureStar} aria-hidden="true">
            <SparkBeaconIcon size={22} accent="gold" animated />
          </span>
          <h2 className={styles.heading} id="departure-heading">
            Ready to check <em>your own policy?</em>
          </h2>
          <p>Sign in to open a private case. Voice orientation with Sanjay stays optional.</p>
          <div className={styles.departureActions}>
            <Button asChild variant="primary" appearance="solid" size="xl" shape="pill">
              <Link href="/workspace" prefetch={false}>
                <ButtonLabel>Open workspace</ButtonLabel>
                <ArrowRightIcon size={18} />
              </Link>
            </Button>
            <Link href="/how-it-works" className={styles.departureLink}>
              See how it works
            </Link>
          </div>
        </div>
      </section>
    </LandingMotion>
  );
}
