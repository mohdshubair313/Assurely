import Link from "next/link";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import { HandLoop } from "@/components/ui/EditorialText";
import { ApprovalGateCard, SourceCard } from "@/components/ui/AffectUI";
import { ArrowRightIcon, GithubIcon } from "@/components/brand/AssurelyIcons";
import StructuredData from "@/components/seo/StructuredData";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";
import { POLICY_GUIDES } from "@/lib/guides";
import { GITHUB_URL } from "@/lib/site-config";

export const metadata = buildPageMetadata({
  title: "Health Insurance Clause Guides",
  description:
    "Plain-language, compliance-safe guides on health insurance clauses in India — room-rent deductions, waiting periods, co-payments, and portability continuity.",
  path: "/guides",
  keywords: [
    "health insurance guides India",
    "room rent deduction guide",
    "waiting period guide",
    "co-payment clause explained",
    "health insurance portability checklist",
  ],
});

export default function GuidesHubPage() {
  return (
    <>
      <StructuredData
        id="assurely-guides-hub-jsonld"
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Guides", path: "/guides" },
        ])}
      />
      <div className="mx-auto max-w-[1040px] px-4 py-12 sm:px-8 sm:py-16">
        <div className="mb-10 max-w-[680px]">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">
            <AssurelyMark size={16} animated={false} />
            <span>Clause Reading Room · India</span>
          </div>
          <h1 className="font-display text-[clamp(2.2rem,4.8vw,3.4rem)] leading-[1.06] tracking-[-0.03em] text-[var(--ink)]">
            Policy clauses, explained <HandLoop tone="gold"><em>calmly.</em></HandLoop>
          </h1>
          <p className="mt-3 text-base leading-[1.7] text-[var(--ink-muted)]">
            Compact reference guides for reading Indian health insurance policy wording, schedules,
            and CIS documents. Every operative figure belongs inside your own verified policy.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {POLICY_GUIDES.map((guide) => (
            <SourceCard
              key={guide.slug}
              eyebrow={guide.eyebrow}
              title={guide.shortTitle}
              description={guide.summary}
              meta={guide.readTime}
              verifiedDate={guide.updatedAt}
              href={`/guides/${guide.slug}`}
              actionLabel="Read guide"
            />
          ))}
        </div>

        <div className="mt-8">
          <ApprovalGateCard
            tone="consent"
            badge="Private workspace"
            title="Ready to check your own policy PDF?"
            description="Upload your wording and schedule privately under explicit consent. Every policy-specific claim carries its source reference and last-verified date."
            footer={
              <>
                <Link
                  href="/workspace"
                  prefetch={false}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#2B3A67] px-5 py-2.5 text-sm font-medium text-[#F7EFE0] transition-colors hover:bg-[#1F2B4E]"
                >
                  Open workspace
                  <ArrowRightIcon size={15} accent="gold" />
                </Link>
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[#C79246]"
                >
                  <GithubIcon size={15} />
                  Contribute on GitHub
                </a>
              </>
            }
          />
        </div>
      </div>
    </>
  );
}
