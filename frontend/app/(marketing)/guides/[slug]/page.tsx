import ClauseVisualizer from "@/components/marketing/ClauseVisualizer";
import ReadingProgressPill from "@/components/marketing/ReadingProgressPill";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import { AnswerBlock, CitationChip, SourceCard } from "@/components/ui/AffectUI";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  ShieldCheckIcon,
} from "@/components/brand/AssurelyIcons";
import StructuredData from "@/components/seo/StructuredData";
import {
  buildArticleJsonLd,
  buildBreadcrumbJsonLd,
  buildFaqPageJsonLd,
  buildPageMetadata,
} from "@/lib/seo";
import { getPolicyGuide, POLICY_GUIDES } from "@/lib/guides";

export function generateStaticParams() {
  return POLICY_GUIDES.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = getPolicyGuide(slug);
  if (!guide) {
    return buildPageMetadata({
      title: "Guide not found",
      path: "/guides",
      noIndex: true,
    });
  }
  return buildPageMetadata({
    title: guide.title,
    description: guide.metaDescription,
    path: `/guides/${guide.slug}`,
    keywords: guide.keywords,
  });
}

export default async function PolicyGuidePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = getPolicyGuide(slug);
  if (!guide) notFound();

  const related = POLICY_GUIDES.filter((item) => item.slug !== guide.slug).slice(0, 3);

  return (
    <>
      <StructuredData
        id={`assurely-guide-${guide.slug}-jsonld`}
        data={[
          buildArticleJsonLd({
            title: guide.title,
            description: guide.metaDescription,
            path: `/guides/${guide.slug}`,
            datePublished: guide.publishedAt,
            dateModified: guide.updatedAt,
            keywords: guide.keywords,
          }),
          buildBreadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Guides", path: "/guides" },
            { name: guide.shortTitle, path: `/guides/${guide.slug}` },
          ]),
          buildFaqPageJsonLd(guide.faqs),
        ]}
      />
      <article className="mx-auto max-w-[820px] px-4 pb-24 pt-10 sm:px-8 sm:pb-24 sm:pt-16">
          <Link
            href="/guides"
            className="mb-6 -ml-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-[var(--ink-muted)] transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C79246] motion-reduce:transition-none"
          >
            <ArrowLeftIcon size={15} />
            All clause guides
          </Link>

          <header className="mb-10">
            <div className="mb-4 flex flex-wrap items-center gap-3 font-mono text-[11px] tracking-[0.12em] text-[#875f1d] dark:text-[#e7c47e]">
              <span>{guide.eyebrow}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted)]">
                <ClockIcon size={13} />
                {guide.readTime}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--ink-muted)]">Updated {guide.updatedAt}</span>
            </div>
            <h1 className="font-display text-[clamp(2.1rem,4.5vw,3.3rem)] leading-[1.08] tracking-[-0.025em] text-[var(--ink)]">
              {guide.title}
            </h1>
            <p className="mt-4 text-base leading-[1.75] text-[var(--ink-muted)]">
              {guide.summary}
            </p>
          </header>

          <div className="mb-10">
            <AnswerBlock
              status="simulation"
              label="Concept guide · Educational only"
              citations={
                <>
                  <CitationChip
                    tone="neutral"
                    label="Issued policy wording & CIS required"
                  />
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-muted)]">
                    <AssurelyMark size={14} animated={false} />
                    General education only
                  </span>
                </>
              }
            >
              <p className="text-sm leading-[1.75] text-[var(--ink)]">{guide.keyTakeaway}</p>
            </AnswerBlock>
          </div>

          <div className="space-y-10">
            {guide.sections.map((section) => (
              <section key={section.heading}>
                <h2 className="font-display text-[1.6rem] leading-[1.2] tracking-[-0.015em] text-[var(--ink)]">
                  {section.heading}
                </h2>
                <p className="mt-3 text-[15px] leading-[1.8] text-[var(--ink-muted)]">
                  {section.body}
                </p>
                <ul className="mt-4 space-y-2.5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
                  {section.checklist.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2.5 text-sm leading-[1.65] text-[var(--ink)]"
                    >
                      <span className="mt-0.5 shrink-0 text-[#496A81] dark:text-[#7FB0B2]">
                        <CheckIcon size={16} />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {guide.slug === "room-rent-deduction" && <ClauseVisualizer />}
          <section className="mt-12 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
            <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.12em] text-[var(--ink)]">
              <ShieldCheckIcon size={17} accent="sky" />
              Source & verification note
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-[var(--ink)]">
              This is an educational concept guide only. No insurer-specific PDF, limit, or waiting period is asserted here. Always confirm applicable terms against your own issued policy wording, Customer Information Sheet (CIS), and current official insurer or IRDAI guidance.
            </p>
            <dl className="mt-4 space-y-3">
              {guide.sourceNotes.map((note) => (
                <div key={note.label}>
                  <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#875f1d] dark:text-[#e7c47e]">
                    {note.label}
                  </dt>
                  <dd className="mt-1 text-sm leading-[1.65] text-[var(--ink-muted)]">
                    {note.detail}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="mt-12" aria-labelledby="guide-faq-heading">
            <h2
              id="guide-faq-heading"
              className="font-display text-[1.6rem] leading-[1.2] tracking-[-0.015em] text-[var(--ink)]"
            >
              Common questions
            </h2>
            <div className="mt-5 space-y-3">
              {guide.faqs.map((faq) => (
                <details
                  key={faq.question}
                  className="group rounded-2xl border border-[var(--line)] bg-[var(--surface)]"
                >
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-5 py-3 text-sm font-semibold text-[var(--ink)] transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--gold-subtle)]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C79246] motion-reduce:transition-none">
                    <span>{faq.question}</span>
                    <span
                      aria-hidden="true"
                      className="shrink-0 text-base font-normal text-[var(--ink-muted)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-open:rotate-45 motion-reduce:transition-none"
                    >
                      +
                    </span>
                  </summary>
                  <p className="px-5 pb-5 pt-1 text-sm leading-[1.75] text-[var(--ink-muted)]">
                    {faq.answer}
                  </p>
                </details>
              ))}
            </div>
          </section>

          <div className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#C79246]/30 bg-gradient-to-br from-[#2B3A67] via-[#344A70] to-[#1B2542] p-7 text-[#F7EFE0] dark:border-[#DFB169]/30 dark:from-[#191612] dark:via-[#161512] dark:to-[#121315]">
            <div>
              <h2 className="font-display text-2xl" style={{ color: "#F7EFE0" }}>Check this clause in your own PDF</h2>
              <p className="mt-1.5 text-sm text-[#D9E2EA] dark:text-[#B7B5AA]">
                Upload your wording and schedule privately under explicit consent.
              </p>
            </div>
            <Link
              href="/workspace"
              prefetch={false}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#F7EFE0] px-5 py-2.5 text-sm font-medium text-[#2B3A67] transition-[background-color,opacity,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-90 dark:bg-[#DFB169] dark:text-[#121315] dark:[@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#E9C483] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F7EFE0] dark:focus-visible:outline-[#DFB169] motion-reduce:transition-none"
            >
              Open workspace
              <ArrowRightIcon size={15} />
            </Link>
          </div>

          <section className="mt-14 border-t border-[var(--line)] pt-10">
            <h2 className="mb-5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">
              Continue reading
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {related.map((item) => (
                <SourceCard
                  key={item.slug}
                  eyebrow={item.eyebrow}
                  title={item.shortTitle}
                  description={item.summary}
                  meta={item.readTime}
                  verifiedDate={item.updatedAt}
                  href={`/guides/${item.slug}`}
                  actionLabel="Read guide"
                />
              ))}
            </div>
          </section>
      </article>
      <ReadingProgressPill targetSelector="article" />
    </>
  );
}
