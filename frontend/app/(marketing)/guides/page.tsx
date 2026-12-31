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
      <div className="relative isolate overflow-x-clip">
        {/* Soft Aurora radial ambient wash — parchment light / warm obsidian dark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] overflow-hidden"
        >
          <div
            className="absolute -top-28 left-[8%] h-[340px] w-[520px] max-w-[90vw] rounded-full opacity-[0.2] blur-3xl dark:opacity-[0.14]"
            style={{
              background:
                "radial-gradient(ellipse at center, #C79246 0%, rgba(199,146,70,0) 70%)",
            }}
          />
          <div
            className="absolute -top-20 right-[6%] h-[320px] w-[480px] max-w-[90vw] rounded-full opacity-[0.18] blur-3xl dark:opacity-[0.14]"
            style={{
              background:
                "radial-gradient(ellipse at center, #66999B 0%, rgba(102,153,155,0) 70%)",
            }}
          />
        </div>

        <div className="mx-auto max-w-[1040px] px-4 py-12 sm:px-8 sm:py-16">
          <div className="mb-10 max-w-[680px]">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)]/90 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)] backdrop-blur-xs">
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {POLICY_GUIDES.map((guide, index) =>
              index === 0 ? (
                <div
                  key={guide.slug}
                  className="rounded-2xl bg-gradient-to-br from-[#C79246]/12 via-transparent to-[#66999B]/10 p-[1px] ring-1 ring-[#C79246]/32 dark:from-[#DFB169]/18 dark:to-[#72BCA9]/12 dark:ring-[#DFB169]/28 lg:col-span-3"
                >
                  <SourceCard
                    eyebrow={`Start here · ${guide.eyebrow}`}
                    title={guide.shortTitle}
                    description={guide.summary}
                    meta={guide.readTime}
                    verifiedDate={guide.updatedAt}
                    href={`/guides/${guide.slug}`}
                    actionLabel="Read guide"
                  />
                </div>
              ) : (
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
              )
            )}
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
                    className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#2B3A67] px-5 py-2.5 text-sm font-medium text-[#F7EFE0] transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#1F2B4E] dark:bg-[#DFB169] dark:text-[#121315] dark:[@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#E9C483] motion-reduce:transition-none"
                  >
                    Open workspace
                    <ArrowRightIcon size={15} accent="gold" />
                  </Link>
                  <a
                    href={GITHUB_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] transition-[border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:border-[#C79246] dark:[@media(hover:hover)_and_(pointer:fine)]:hover:border-[#DFB169] motion-reduce:transition-none"
                  >
                    <GithubIcon size={15} />
                    Contribute on GitHub
                  </a>
                </>
              }
            />
          </div>
        </div>
      </div>
    </>
  );
}
