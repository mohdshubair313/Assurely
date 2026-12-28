import Card from "@/components/ui/Card";
import StatusPill from "@/components/ui/StatusPill";
import { AlertIcon, ClockIcon, ScaleIcon, ShieldCheckIcon } from "@/components/brand/AssurelyIcons";

/**
 * AgentClaimChecker — "What did they tell you?" verbal promise checker.
 *
 * PRD §4: "Evaluates verbal agent sales claims against sworn IRDAI
 * filings, highlighting non-binding discrepancies with Supreme Court
 * case citations (Jacob Punnen v. United India Insurance)."
 *
 * Cross-checked against backend:
 *   - Matches user verbal claims against policy_terms & retrieved_facts.
 *   - Flags discrepancies using the two-tier severity system (Clay for binding mismatches).
 *   - AGENTS.md rule 6: Every claim carries source + last-verified date.
 */

export interface AgentClaimCheckerProps {
  /** What the sales agent verbally claimed */
  verbalClaim: string;
  /** IRDAI verification finding */
  irdaiFinding: {
    matches: boolean;
    clause_wording: string;
    source: string;
    discrepancies: string[];
    case_citations?: string[];
  };
  /** ISO date of last verification check */
  lastVerified: string;
}

export default function AgentClaimChecker(props: AgentClaimCheckerProps) {
  const { verbalClaim, irdaiFinding, lastVerified } = props;

  const statusVariant = irdaiFinding.matches ? "verified" : "conflicting";

  return (
    <Card variant="raised" className="max-w-lg overflow-hidden border-line shadow-card">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#fff0cf]/16 bg-gradient-to-r from-[#092f72] to-[#123d7a] px-6 py-3.5 text-[#fff0cf]">
        <h3 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#fff0cf]">
          <ShieldCheckIcon size={15} accent="gold" aria-hidden="true" />
          <span>What did they tell you?</span>
        </h3>
        <span className="font-mono text-[11px] text-[#d9e3ef]">
          Verbal Promise Checker
        </span>
      </div>

      <div className="space-y-5 p-6">
        {/* Verbal claim quote box */}
        <div className="rounded-xl border border-[#c39445]/30 bg-sand-subtle p-4">
          <p className="mb-2 flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-ink-muted">
            <span className="h-2 w-2 rounded-full bg-[#c39445]" aria-hidden="true" />
            Agent&apos;s Verbal Representation
          </p>
          <blockquote className="font-body text-sm italic leading-relaxed text-ink">
            &ldquo;{verbalClaim}&rdquo;
          </blockquote>
        </div>

        {/* IRDAI finding */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <StatusPill status={statusVariant} />
            <span className="font-body text-xs text-ink-muted">
              {irdaiFinding.matches
                ? "Verbal claim matches sworn IRDAI filing"
                : "Discrepancy found against policy filing"}
            </span>
          </div>

          {/* Actual policy clause */}
          <div>
            <p className="mb-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-harbor">
              Sworn IRDAI Policy Wording
            </p>
            <blockquote className="rounded-r border-l-2 border-[#5ba9d8] bg-surface-raised py-1.5 pl-3 font-mono text-sm italic text-ink-muted">
              &ldquo;{irdaiFinding.clause_wording}&rdquo;
            </blockquote>
          </div>

          {/* Discrepancies flagged in Clay */}
          {irdaiFinding.discrepancies.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-mono text-xs font-semibold uppercase tracking-wider text-clay">
                Discrepancies Identified
              </p>
              <ul className="space-y-1.5">
                {irdaiFinding.discrepancies.map((d, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2 rounded-lg border border-clay/20 bg-clay-subtle/50 p-2.5 text-sm text-ink"
                  >
                    <AlertIcon size={15} className="mt-0.5 shrink-0 text-clay" aria-hidden="true" />
                    <span className="font-body text-xs leading-relaxed">{d}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Case citations */}
          {irdaiFinding.case_citations && irdaiFinding.case_citations.length > 0 && (
            <div className="border-t border-line pt-3">
              <p className="mb-1.5 font-mono text-xs uppercase tracking-wider text-ink-muted">
                Supreme Court Precedent
              </p>
              {irdaiFinding.case_citations.map((c, i) => (
                <p
                  key={i}
                  className="flex items-center gap-2 rounded-lg bg-sky-subtle/70 p-2.5 font-mono text-xs text-harbor"
                >
                  <ScaleIcon size={14} accent="navy" className="shrink-0" aria-hidden="true" />
                  <span>{c}</span>
                </p>
              ))}
            </div>
          )}
        </div>

        {/* Source footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 font-mono text-xs text-ink-muted">
          <p>
            <span className="font-semibold uppercase tracking-wider text-harbor">Source:</span>{" "}
            {irdaiFinding.source}
          </p>
          <p className="inline-flex items-center gap-1 rounded-full border border-[#c39445]/30 bg-sand-subtle px-2.5 py-0.5 text-[11px]">
            <ClockIcon size={12} accent="gold" aria-hidden="true" />
            <span>Last verified: {lastVerified}</span>
          </p>
        </div>
      </div>
    </Card>
  );
}
