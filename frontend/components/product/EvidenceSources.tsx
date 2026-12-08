"use client";

import { RiExternalLinkLine, RiFileTextLine } from "@create-ui/assets/icons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
import type { Citation } from "@/lib/api-client";

export default function EvidenceSources({ citation }: { citation: Citation }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-body-xs text-placeholder">
        <span>Source: {citation.source}</span>
        <Badge variant="neutral" appearance="outline" size="xs" shape="pill">
          Last verified: {citation.last_verified}
        </Badge>
      </div>

      <Accordion type="single" collapsible appearance="ghost-underline">
        <AccordionItem value="sources">
          <AccordionTrigger icon={<RiFileTextLine />}>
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
                      className="flex flex-col gap-1.5 rounded-xl border border-light bg-static p-3"
                    >
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex w-fit items-center gap-1 text-body-xs font-semibold text-primary-base hover:text-primary-strong hover:underline"
                      >
                        <span>
                          {label} · PDF page {reference.pdf_page} · {reference.clause}
                        </span>
                        <RiExternalLinkLine className="size-3.5" aria-hidden="true" />
                      </a>
                      <span className="text-body-xs text-body leading-relaxed">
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
