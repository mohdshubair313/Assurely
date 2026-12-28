import type { Metadata } from "next";
import HeroSection from "@/components/marketing/HeroSection";
import LandingExperience from "@/components/marketing/LandingExperience";
import StructuredData from "@/components/seo/StructuredData";
import { buildFaqPageJsonLd, buildPageMetadata } from "@/lib/seo";
import { SITE_DESCRIPTION } from "@/lib/site-config";

const landingFaqs = [
  {
    question: "Can this preview verify a policy?",
    answer:
      "No. These interactive examples explain what to look for. No policy document is connected here, so no policy-specific answer or figure is verified.",
  },
  {
    question: "How does Assurely handle numbers, limits, and clause wording?",
    answer:
      "Anything with a single factual answer — eligibility, exclusions, sum-insured limits, premium figures, and effective dates — comes from deterministic policy-term lookups. Retrieval is used strictly to explain clause wording alongside a source and last-verified date.",
  },
  {
    question: "What if I need a human advisor?",
    answer:
      "You can identify questions that need human review inside the workspace. Escalation gates delivery of sensitive answers while keeping the full evidence report visible for advisor sign-off.",
  },
  {
    question: "Which insurance can I explore right now?",
    answer:
      "This release focuses on health insurance in India. Every comparison uses need-fit framing rather than promotional scores — start with your needs, then examine the policy wording and its conditions.",
  },
  {
    question: "Does signing in grant data or voice consent?",
    answer:
      "No. Account sign-in only opens your private workspace. Processing health details, storing policy documents, saving profiles, and enabling the voice guide each require separate explicit consent switches.",
  },
  {
    question: "Is Assurely open source? How can I contribute?",
    answer:
      "Yes. You can inspect the repository, open issues, or submit improvements on GitHub at github.com/mohdshubair313/assurely.",
  },
] as const;

export const metadata: Metadata = buildPageMetadata({
  title: "Assurely — Insurance shouldn’t make you guess",
  absoluteTitle: true,
  description: SITE_DESCRIPTION,
  path: "/",
});

export default function LandingPage() {
  return (
    <>
      <StructuredData
        id="assurely-landing-faq"
        data={buildFaqPageJsonLd(landingFaqs)}
      />
      <HeroSection />
      <LandingExperience />
    </>
  );
}
