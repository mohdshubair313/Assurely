"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import AccountMenu from "@/components/auth/AccountMenu";
import ThemeToggle from "@/components/ui/ThemeToggle";
import { CASE_CHANGE_EVENT, readStoredWorkspaceCaseId, writeStoredWorkspaceCaseId } from "@/lib/workspace-case";
import { UUID } from "@/lib/api-contracts";
import styles from "./ProductNav.module.css";

const sections = [["/workspace", "Workspace"], ["/comparison", "Report"], ["/explore", "Cost Explorer"], ["/voice-development", "Voice"]] as const;
const more = [["/intake", "Guided intake"], ["/handoff", "Review status"], ["/advisor", "Advisor"], ["/billing", "Plans & billing"], ["/guides", "Clause guides"], ["/how-it-works", "How it works"]] as const;

const casePages: readonly string[] = ["/workspace", "/comparison", "/handoff", "/intake", "/voice-development"];

function readActiveCaseId(): string {
  const rawHash = window.location.hash.slice(1).trim();
  if (UUID.test(rawHash)) {
    return rawHash.toLowerCase();
  }
  return readStoredWorkspaceCaseId();
}

function subscribeCaseChange(callback: () => void) {
  function handleUrlChange() {
    const rawHash = window.location.hash.slice(1).trim();
    if (UUID.test(rawHash)) {
      writeStoredWorkspaceCaseId(rawHash);
    }
    callback();
  }

  function handleCaseChange(event: Event) {
    const detail = (event as CustomEvent<{ sessionId?: unknown }>).detail;
    if (detail && typeof detail.sessionId === "string") {
      writeStoredWorkspaceCaseId(detail.sessionId);
    }
    callback();
  }

  window.addEventListener("hashchange", handleUrlChange);
  window.addEventListener("popstate", handleUrlChange);
  window.addEventListener(CASE_CHANGE_EVENT, handleCaseChange);
  return () => {
    window.removeEventListener("hashchange", handleUrlChange);
    window.removeEventListener("popstate", handleUrlChange);
    window.removeEventListener(CASE_CHANGE_EVENT, handleCaseChange);
  };
}

export default function ProductNav({ legacySignedIn = false }: { legacySignedIn?: boolean }) {
  const pathname = usePathname();
  const details = useRef<HTMLDetailsElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const caseId = useSyncExternalStore(subscribeCaseChange, readActiveCaseId, () => "");

  useEffect(() => {
    const rawHash = window.location.hash.slice(1).trim();
    if (UUID.test(rawHash)) {
      writeStoredWorkspaceCaseId(rawHash);
    }
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (details.current && target instanceof Node && !details.current.contains(target)) {
        details.current.open = false;
        setMoreOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [moreOpen]);

  function closeMore() {
    if (details.current) {
      details.current.open = false;
    }
    setMoreOpen(false);
  }

  function sectionLink([href, label]: readonly [string, string]) {
    const carryCase = casePages.includes(pathname) && casePages.includes(href) && UUID.test(caseId);
    return (
      <Link
        key={href}
        href={carryCase ? `${href}#${caseId}` : href}
        prefetch={false}
        aria-current={pathname === href ? "page" : undefined}
        onClick={closeMore}
      >
        {label}
      </Link>
    );
  }

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link href="/" className={styles.brand}>
          <AssurelyMark size={25} />
          Assurely
        </Link>
        <nav aria-label="Workspace navigation" className={styles.sections}>
          {sections.map(sectionLink)}
          <details
            ref={details}
            className={styles.more}
            onToggle={(event) => setMoreOpen(event.currentTarget.open)}
            onBlur={(event) => {
              const nextFocus = event.relatedTarget;
              if (nextFocus instanceof Node && !event.currentTarget.contains(nextFocus)) {
                closeMore();
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                closeMore();
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}
          >
            <summary>{more.find(([href]) => href === pathname)?.[1] ?? "More"}</summary>
            <div>{more.map(sectionLink)}</div>
          </details>
        </nav>
        <div className={styles.account}>
          <ThemeToggle />
          <AccountMenu legacySignedIn={legacySignedIn} signedInClassName={styles.signedInPill} />
        </div>
      </div>
    </header>
  );
}
