"use client";
import { useEffect, useState } from "react";
import { Badge } from "@/components/createui/badge";
import type { PrivateAnswer } from "@/lib/private-policy-api";

export default function PrivatePolicyEvidence({ answer }: { answer: PrivateAnswer }) {
  const sourced = answer.claims.length > 0 || answer.supporting_clauses.length > 0;
  const [current, setCurrent] = useState(() => Date.parse(answer.display_until) > Date.now());
  useEffect(() => {
    const expire = () => setCurrent(false);
    const visibility = () => { if (document.visibilityState !== "visible") expire(); };
    const timer = setTimeout(expire, Math.max(0, Date.parse(answer.display_until) - Date.now()));
    window.addEventListener("blur", expire); window.addEventListener("offline", expire);
    document.addEventListener("visibilitychange", visibility);
    return () => { clearTimeout(timer); window.removeEventListener("blur", expire); window.removeEventListener("offline", expire); document.removeEventListener("visibilitychange", visibility); };
  }, [answer.display_until]);
  if (sourced && !current) return <p role="status">Refresh this answer to recheck permission, document revision and review approval before reading its explanation or evidence.</p>;
  return <>
    <Badge variant={answer.status === "answered" ? "success" : "warning"} appearance="soft" size="md">{answer.status.replaceAll("_", " ")}</Badge>
    <p style={{ whiteSpace: "pre-wrap" }}>{answer.explanation}</p>
    {answer.supporting_clauses.length > 0 && <section aria-label="Evidence awaiting review"><p>Supporting excerpts only — applicability is awaiting review.</p>{answer.supporting_clauses.map((source, index) => <details key={index}><summary>Review evidence · page {source.pdf_page} · Last verified {source.last_verified}</summary><p>{source.quote}</p><a href={source.url} target="_blank" rel="noopener noreferrer">Open {source.clause} on page {source.pdf_page}</a></details>)}</section>}
    {answer.claims.map((claim, index) => <div key={index}>{claim.sources.map((source, sourceIndex) => <details key={sourceIndex}>
      <summary>Policy page {source.pdf_page} · Last verified {source.last_verified}</summary>
      <p>{source.quote}</p><a href={source.url} target="_blank" rel="noopener noreferrer">Open {source.clause} on page {source.pdf_page}</a>
    </details>)}</div>)}
    {answer.calculations.map((calculation, index) => <details key={index}><summary>{calculation.label}: {String(calculation.result)}</summary><p>{calculation.expression}</p>
      <dl>{Object.entries(calculation.inputs).map(([name, value]) => <div key={name}><dt>{name.replaceAll("_", " ")}</dt><dd>{String(value)}</dd></div>)}</dl></details>)}
  </>;
}
