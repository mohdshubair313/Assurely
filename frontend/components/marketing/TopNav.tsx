"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { useUser } from "@clerk/nextjs";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import { ArrowRightIcon, CloseIcon, GithubIcon, MenuIcon } from "@/components/brand/AssurelyIcons";
import { clerkConfigured } from "@/lib/auth-config";
import { GITHUB_URL } from "@/lib/site-config";
import ThemeToggle from "@/components/ui/ThemeToggle";
import AccountMenu from "@/components/auth/AccountMenu";
import styles from "./CelestialHero.module.css";

const links = [
  ["How it works", "/#how-it-works"],
  ["Guides", "/guides"],
  ["Cost explorer", "/explore"],
  ["What we compare", "/#what-we-compare"],
  ["Policy decoder", "/#policy-decoder"],
  ["Audit trail", "/#trust"],
  ["FAQ", "/#faq"],
];

function ClerkMobileAuthItem({ onNavigate }: { onNavigate: () => void }) {
  const { isLoaded, isSignedIn } = useUser();
  if (!isLoaded || isSignedIn) return null;
  return (
    <Link href="/sign-in" prefetch={false} onClick={onNavigate}>
      Sign in
    </Link>
  );
}

function MobileAuthItem({ onNavigate }: { onNavigate: () => void }) {
  if (!clerkConfigured) {
    return (
      <Link href="/sign-in" prefetch={false} onClick={onNavigate}>
        Sign in
      </Link>
    );
  }
  return <ClerkMobileAuthItem onNavigate={onNavigate} />;
}

export default function TopNav() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const celestial = pathname === "/";
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !headerRef.current?.contains(target)) {
        setOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  return (
    <header
      ref={headerRef}
      className={celestial ? `${styles.header} celestial-nav` : "reference-nav"}
      onBlur={(event) => {
        const nextFocus = event.relatedTarget;
        if (open && nextFocus instanceof Node && !event.currentTarget.contains(nextFocus)) {
          setOpen(false);
        }
      }}
    >
      <nav className={celestial ? styles.nav : "reference-container nav-inner"} aria-label="Main navigation">
        <Link href="/" className={celestial ? styles.brand : "brand"}>
          <span className={celestial ? styles.brandIcon : "brand-shield"}>
            <AssurelyMark size={celestial ? 30 : 28} variant={celestial ? "light" : "default"} animated />
          </span>
          Assurely
        </Link>
        <div className={celestial ? styles.links : "nav-links"}>
          {links.map(([label, href]) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
        </div>
        <div className={celestial ? `${styles.navActions} nav-actions-celestial` : "nav-actions"}>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="nav-github-link"
            aria-label="Contribute to Assurely on GitHub"
            title="Contribute on GitHub"
            style={
              celestial
                ? { color: "#fff0cf", borderColor: "rgba(255, 239, 213, 0.24)", background: "rgba(255, 240, 207, 0.06)", backdropFilter: "blur(8px)" }
                : undefined
            }
          >
            <GithubIcon size={16} animated />
          </a>
          <ThemeToggle />
          <AccountMenu className={celestial ? styles.signIn : "sign-in-link"} />
          <Link className={celestial ? styles.navCta : "pill-button small"} href="/workspace" prefetch={false}>
            Open workspace
          </Link>
          <button
            ref={menuButtonRef}
            type="button"
            className={celestial ? styles.menuButton : "mobile-nav-toggle"}
            onClick={() => setOpen((previous) => !previous)}
            aria-expanded={open}
            aria-controls="mobile-navigation"
            aria-label={open ? "Close navigation" : "Open navigation"}
          >
            {open ? <CloseIcon size={18} /> : <MenuIcon size={18} />}
          </button>
        </div>
      </nav>
      {open && (
        <div id="mobile-navigation" className={celestial ? styles.mobileMenu : "mobile-links"}>
          {links.map(([label, href]) => (
            <Link key={href} href={href} onClick={() => setOpen(false)}>
              {label}
            </Link>
          ))}
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
          >
            <GithubIcon size={16} />
            Contribute on GitHub
          </a>
          <MobileAuthItem onNavigate={() => setOpen(false)} />
          <Link href="/workspace" prefetch={false} onClick={() => setOpen(false)} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            Open workspace <ArrowRightIcon size={16} />
          </Link>
        </div>
      )}
    </header>
  );
}
