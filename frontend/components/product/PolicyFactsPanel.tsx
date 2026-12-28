import Card from "@/components/ui/Card";
import StatusPill, { type VerificationStatus } from "@/components/ui/StatusPill";
import EvidenceLabel from "@/components/ui/EvidenceLabel";
import { AlertIcon, FileClauseIcon } from "@/components/brand/AssurelyIcons";

/**
 * PolicyFactsPanel — "Policy Facts IRDAI Register & Exhibit B Inspector"
 *
 * Structured matrix of verified policy facts: verbatim clause wording,
 * plain-language translation, numeric cost impact, and source reference.
 *
 * Cross-checked against backend:
 *   - LLD § 7.4 / policy_terms table (deterministic limits, waiting periods, exclusions)
 *   - backend/app/api/v1/message.py MessageResponse.citations list
 *   - AGENTS.md rule 5: deterministic policy_terms lookups, never LLM hallucination.
 *   - AGENTS.md rule 6: every claim carries source + last-verified date.
 */

export interface PolicyFact {
  category: string;
  clause_wording: string;
  plain_language: string;
  numeric_impact?: string;
  source: {
    document: string;
    section?: string;
    page?: number;
    url?: string;
  };
  verification_status: VerificationStatus;
  last_verified: string;
}

export interface PolicyFactsPanelProps {
  planName?: string;
  policyUIN?: string;
  facts?: PolicyFact[];
  citations?: Array<{
    claim?: string;
    source: string;
    url?: string;
    clause?: string;
    retrieved_at?: string;
  }>;
}

export default function PolicyFactsPanel({
  planName = "Policy facts",
  policyUIN,
  facts = [],
  citations,
}: PolicyFactsPanelProps) {
  const displayFacts: PolicyFact[] =
    facts.length > 0
      ? facts
      : (citations || []).map((c) => ({
          category: c.clause || "Policy Clause",
          clause_wording: c.claim || "Refer to your issued policy document for exact wording.",
          plain_language: "Linked to the cited source record below.",
          numeric_impact: undefined,
          source: {
            document: c.source,
            section: c.clause,
            page: undefined,
            url: c.url,
          },
          verification_status: "caveat" as VerificationStatus,
          last_verified: c.retrieved_at ? c.retrieved_at.split("T")[0] : "Date unavailable",
        }));

  return (
    <Card variant="raised" className="overflow-hidden border-line">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f7efe0]/16 bg-gradient-to-r from-[#2b3a67] via-[#344a6e] to-[#1f2b4e] px-6 py-4 text-[#f7efe0]">
        <div>
          <h3 className="font-display text-h3 font-normal text-[#f7efe0]">{planName}</h3>
          {policyUIN && (
            <p className="mt-0.5 font-mono text-xs text-[#d9e3ef]">
              UIN: {policyUIN}
            </p>
          )}
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#dfb169]/35 bg-[#f7efe0]/10 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#f7efe0]">
          <FileClauseIcon size={13} accent="gold" aria-hidden="true" />
          Policy Facts Register
        </span>
      </div>

      {/* Fact rows */}
      <div className="divide-y divide-line">
        {displayFacts.length === 0 && (
          <p className="p-6 text-sm leading-relaxed text-ink-muted">
            No verified policy facts supplied yet. Upload your issued policy wording and personal schedule in the workspace to inspect source-linked terms.
          </p>
        )}
        {displayFacts.map((fact, idx) => (
          <div key={idx} className="space-y-3 p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <h4 className="font-body text-base font-semibold text-ink">
                {fact.category}
              </h4>
              <StatusPill status={fact.verification_status} />
            </div>

            {/* Verbatim clause */}
            <blockquote className="rounded-r border-l-2 border-[#c39445] bg-surface-raised/70 py-1.5 pl-3 font-mono text-sm italic text-ink-muted">
              &ldquo;{fact.clause_wording}&rdquo;
            </blockquote>

            {/* Plain language explanation */}
            <p className="font-body text-sm leading-relaxed text-ink">
              {fact.plain_language}
            </p>

            {/* Numeric impact with severity split */}
            {fact.numeric_impact && (
              <p
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 font-mono text-xs tabular-nums ${
                  fact.verification_status === "risk"
                    ? "border border-clay/25 bg-clay-subtle font-semibold text-clay"
                    : "border border-amber/25 bg-amber-subtle text-amber"
                }`}
              >
                <AlertIcon size={14} aria-hidden="true" />
                <span>{fact.numeric_impact}</span>
              </p>
            )}

            {/* Source & verification evidence */}
            <EvidenceLabel
              entries={[
                { key: "Source", value: fact.source.document },
                ...(fact.source.section
                  ? [
                      {
                        key: "Clause",
                        value: `${fact.source.section}${
                          fact.source.page ? ` · Page ${fact.source.page}` : ""
                        }`,
                      },
                    ]
                  : []),
              ]}
              lastVerified={fact.last_verified}
            />
          </div>
        ))}
      </div>
    </Card>
  );
}
