"use client";

import { useEffect, useState } from "react";
import { RiExternalLinkLine, RiFileTextLine, RiTimeLine } from "@create-ui/assets/icons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
import { InlineAlert, InlineAlertContent, InlineAlertDescription, InlineAlertIcon } from "@/components/createui/inline-alert";
import type { PrivateAnswer } from "@/lib/private-policy-api";

export default function PrivatePolicyEvidence({ answer }: { answer: PrivateAnswer }) {
  const sourced = answer.claims.length > 0 || answer.supporting_clauses.length > 0;
  const [current, setCurrent] = useState(() => Date.parse(answer.display_until) > Date.now());

  useEffect(() => {
    const expire = () => setCurrent(false);
    const visibility = () => {
      if (document.visibilityState !== "visible") expire();
    };
    const timer = setTimeout(expire, Math.max(0, Date.parse(answer.display_until) - Date.now()));
    window.addEventListener("blur", expire);
    window.addEventListener("offline", expire);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("blur", expire);
      window.removeEventListener("offline", expire);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [answer.display_until]);

  if (sourced && !current) {
    return (
      <InlineAlert variant="warning" appearance="soft" role="status">
        <InlineAlertIcon>
          <RiTimeLine />
        </InlineAlertIcon>
        <InlineAlertContent>
          <InlineAlertDescription className="line-clamp-none">
            Refresh this answer to recheck permission, document revision and review approval before reading its explanation or evidence.
          </InlineAlertDescription>
        </InlineAlertContent>
      </InlineAlert>
    );
  }

  const badgeVariant =
    answer.status === "answered"
      ? "success"
      : answer.status === "needs_input"
      ? "info"
      : "warning";

  return (
    <div className="flex flex-col gap-3">
      <Badge variant={badgeVariant} appearance="soft" size="md" shape="pill">
        {answer.status.replaceAll("_", " ")}
      </Badge>

      <p className="whitespace-pre-wrap text-body-sm text-strongest leading-relaxed">
        {answer.explanation}
      </p>

      {answer.supporting_clauses.length > 0 && (
        <section
          aria-label="Evidence awaiting review"
          className="flex flex-col gap-2 rounded-xl border border-warning-weak bg-warning-weakest p-3.5"
        >
          <p className="text-body-xs font-medium text-strongest">
            Supporting excerpts only — applicability is awaiting review.
          </p>
          <Accordion type="multiple" appearance="outline-rounded">
            {answer.supporting_clauses.map((source, index) => (
              <AccordionItem key={index} value={`support-${index}`}>
                <AccordionTrigger icon={<RiFileTextLine />}>
                  <span>
                    Review evidence · page {source.pdf_page} · Last verified {source.last_verified}
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <blockquote className="border-l-2 border-primary-base pl-3 text-body-xs italic text-body">
                    {source.quote}
                  </blockquote>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-fit items-center gap-1 text-body-xs font-medium text-primary-base hover:text-primary-strong hover:underline"
                  >
                    <span>
                      Open {source.clause} on page {source.pdf_page}
                    </span>
                    <RiExternalLinkLine className="size-3.5" aria-hidden="true" />
                  </a>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      )}

      {answer.claims.map((claim, index) => (
        <Accordion key={index} type="multiple" appearance="outline-rounded">
          {claim.sources.map((source, sourceIndex) => (
            <AccordionItem key={sourceIndex} value={`claim-${index}-${sourceIndex}`}>
              <AccordionTrigger icon={<RiFileTextLine />}>
                <span>
                  Policy page {source.pdf_page} · Last verified {source.last_verified}
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <blockquote className="border-l-2 border-primary-base pl-3 text-body-xs italic text-body">
                  {source.quote}
                </blockquote>
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-fit items-center gap-1 text-body-xs font-medium text-primary-base hover:text-primary-strong hover:underline"
                >
                  <span>
                    Open {source.clause} on page {source.pdf_page}
                  </span>
                  <RiExternalLinkLine className="size-3.5" aria-hidden="true" />
                </a>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      ))}

      {answer.calculations.length > 0 && (
        <Accordion type="multiple" appearance="filled-rounded">
          {answer.calculations.map((calculation, index) => (
            <AccordionItem key={index} value={`calc-${index}`}>
              <AccordionTrigger>
                <span className="font-numeric">
                  {calculation.label}: {String(calculation.result)}
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <p className="font-numeric text-body-xs text-body">{calculation.expression}</p>
                <dl className="grid gap-2 sm:grid-cols-2">
                  {Object.entries(calculation.inputs).map(([name, value]) => (
                    <div key={name} className="rounded-lg border border-light bg-static px-3 py-2">
                      <dt className="text-ui-caption-xs text-placeholder capitalize">
                        {name.replaceAll("_", " ")}
                      </dt>
                      <dd className="font-numeric text-body-xs font-medium text-strongest">
                        {String(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </div>
  );
}
