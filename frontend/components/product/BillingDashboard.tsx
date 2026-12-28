"use client";

import Link from "next/link";
import {
  ArrowRightIcon,
  CheckIcon,
  FileClauseIcon,
  ShieldCheckIcon,
  SparkBeaconIcon,
} from "@/components/brand/AssurelyIcons";
import styles from "./BillingDashboard.module.css";

const PLAN_PREVIEWS = [
  {
    id: "explorer",
    name: "Household Explorer",
    badge: "Active preview",
    price: "Preview",
    note: "No billing active during development",
    summary: "Read clause guides, run the fictional sample decoder, and test private workflows locally.",
    features: [
      "Policy decoder & interactive clause guides",
      "Private case workspace & consent controls",
      "Source-cited answers with explicit hold status",
      "No payment card or subscription required",
    ],
    ctaLabel: "Open workspace",
    href: "/workspace",
    featured: false,
  },
  {
    id: "family",
    name: "Family Policy Review",
    badge: "Planned tier",
    price: "TBD",
    note: "Pricing will be published before launch",
    summary: "Designed for households tracking multiple PDFs, endorsements, and renewal portability checks.",
    features: [
      "Multiple household policy folders",
      "Side-by-side clause comparison reports",
      "Independent human-review request tracking",
      "Optional voice orientation sessions (consent-gated)",
    ],
    ctaLabel: "See how review works",
    href: "/how-it-works",
    featured: true,
  },
  {
    id: "advisory",
    name: "Advisory Practice",
    badge: "Planned tier",
    price: "TBD",
    note: "Scoped after Phase 1 validation",
    summary: "Planned workspace tooling for licensed reviewers inspecting signed evidence snapshots.",
    features: [
      "Dedicated advisor review queue & audit trail",
      "Immutable digest-bound approval records",
      "Role-isolated reviewer access controls",
      "Source expiry monitoring & re-verification prompts",
    ],
    ctaLabel: "View advisor gate",
    href: "/advisor",
    featured: false,
  },
] as const;

/** Affect-UI-inspired Settings Subscription + Pricing Plans preview (no live billing/charges). */
export default function BillingDashboard() {
  return (
    <div className={styles.page}>
      <header className={styles.heroBand}>
        <p className={styles.eyebrow}>
          <span aria-hidden="true" />
          Preview · No billing active
        </p>
        <h1 className={styles.title}>Plans &amp; subscription settings</h1>
        <p className={styles.lede}>
          Assurely is currently in development preview. No subscriptions, paid charges, or payment methods are active on this account.
        </p>
      </header>

      {/* Settings Subscription summary panel */}
      <section className={styles.subCard} aria-labelledby="current-plan-heading">
        <div className={styles.subMain}>
          <span className={styles.subBadge}>
            <ShieldCheckIcon size={13} accent="gold" aria-hidden="true" />
            Current workspace mode
          </span>
          <h2 id="current-plan-heading" className={styles.subTitle}>
            Local Development Preview
          </h2>
          <p className={styles.subDesc}>
            All consent switches, private policy storage rules, and review gates run without billing. Paid voice sessions remain disabled unless separately authorized.
          </p>
        </div>

        <div className={styles.subStats}>
          <div className={styles.statBox}>
            <span>Active charge</span>
            <strong>None</strong>
          </div>
          <div className={styles.statBox}>
            <span>Payment method</span>
            <strong>Not connected</strong>
          </div>
          <div className={styles.statBox}>
            <span>Voice minutes</span>
            <strong>Disabled (fixture)</strong>
          </div>
        </div>
      </section>

      {/* Pricing Plans grid */}
      <section aria-labelledby="plans-heading">
        <div className={styles.sectionHead}>
          <h2 id="plans-heading" className={styles.sectionTitle}>
            Planned tiers
          </h2>
          <p className={styles.sectionNote}>
            Need-fit scope preview only — final pricing and terms will be confirmed before any paid plan launches.
          </p>
        </div>

        <div className={styles.planGrid}>
          {PLAN_PREVIEWS.map((plan) => (
            <article
              key={plan.id}
              className={`${styles.planCard} ${plan.featured ? styles.planFeatured : ""}`}
            >
              <div className={styles.planHead}>
                <span className={styles.planBadge}>
                  <SparkBeaconIcon size={12} accent="gold" aria-hidden="true" />
                  {plan.badge}
                </span>
                <h3 className={styles.planName}>{plan.name}</h3>
                <div className={styles.planPriceRow}>
                  <strong>{plan.price}</strong>
                  <span>{plan.note}</span>
                </div>
                <p className={styles.planSummary}>{plan.summary}</p>
              </div>

              <ul className={styles.featureList}>
                {plan.features.map((feature) => (
                  <li key={feature}>
                    <CheckIcon size={15} aria-hidden="true" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              <Link
                href={plan.href}
                prefetch={false}
                className={plan.featured ? styles.planBtnPrimary : styles.planBtn}
              >
                {plan.ctaLabel}
                <ArrowRightIcon size={14} aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      </section>

      {/* Empty invoice history state */}
      <section className={styles.invoiceCard} aria-labelledby="invoices-heading">
        <div className={styles.invoiceHead}>
          <FileClauseIcon size={17} accent="sky" aria-hidden="true" />
          <h2 id="invoices-heading">Invoice history</h2>
        </div>
        <p className={styles.invoiceEmpty}>
          No invoices recorded. Billing integration is intentionally inactive in this phase — you will never be charged automatically.
        </p>
      </section>
    </div>
  );
}
