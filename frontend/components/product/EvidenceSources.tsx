"use client";

import { ExternalLinkIcon, FileClauseIcon } from "@/components/brand/AssurelyIcons";
import { CitationChip } from "@/components/ui/AffectUI";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import type { Citation } from "@/lib/api-client";

export default function EvidenceSources({ citation }: { citation: Citation }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-body-xs">
        <CitationChip
          label={citation.source}
          lastVerified={`Verified ${citation.last_verified}`}
          tone="verified"
        />
      </div>

      <Accordion type="single" collapsible appearance="ghost-underline">
        <AccordionItem value="sources">
          <AccordionTrigger icon={<FileClauseIcon size={15} accent="sky" />}>
            <span>Source documents and conditions</span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="flex flex-col gap-3">
              {([
                ["Policy fact", citation.references],
                ["Applicability", citation.applicability_evidence],
                ["Condition", citation.condition_evidence],
              ] as const).map(([label, references]) =>
                references?.map((reference, index) => {
                  let link: URL;
                  try {
                    link = new URL(reference.url);
                    if (link.protocol !== "https:" || link.username || link.password) return null;
                    link.hash = `page=${reference.pdf_page}`;
                  } catch {
                    return null;
                  }
                  return (
                    <div
                      key={`${label}-${index}`}
                      className="flex flex-col gap-1.5 rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface)] p-3.5"
                    >
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 w-fit items-center gap-1.5 py-2 text-body-xs font-semibold text-primary-base hover:text-primary-strong hover:underline"
                      >
                        <span>
                          {label} · PDF page {reference.pdf_page} · {reference.clause}
                        </span>
                        <ExternalLinkIcon size={13} aria-hidden="true" />
                      </a>
                      <span className="text-body-xs leading-relaxed text-body">
                        {reference.quote}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
