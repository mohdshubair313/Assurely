"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { useUser } from "@clerk/nextjs";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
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
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();
  const celestial = pathname === "/";
  const reduceMotion = useReducedMotion();
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const syncScroll = () => {
      const next = window.scrollY > 48;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    const rafId = window.requestAnimationFrame(syncScroll);
    window.addEventListener("scroll", syncScroll, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", syncScroll);
    };
  }, []);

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
      data-scrolled={scrolled ? "true" : undefined}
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
            className={celestial ? `nav-github-link ${styles.githubLink}` : "nav-github-link"}
            aria-label="Contribute to Assurely on GitHub"
            title="Contribute on GitHub"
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
      <AnimatePresence>
        {open && (
          <motion.div
            key="mobile-navigation"
            id="mobile-navigation"
            className={celestial ? styles.mobileMenu : "mobile-links"}
            style={{ transformOrigin: "top right" }}
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, transform: "translateY(-6px) scale(0.96)" }
            }
            animate={
              reduceMotion
                ? { opacity: 1 }
                : { opacity: 1, transform: "translateY(0px) scale(1)" }
            }
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, transform: "translateY(-4px) scale(0.97)" }
            }
            transition={{
              duration: reduceMotion ? 0.12 : 0.18,
              ease: [0.23, 1, 0.32, 1],
            }}
          >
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
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
