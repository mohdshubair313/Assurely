import type { Metadata } from "next";
import Link from "next/link";
import { AuthSlideshow } from "@/components/auth/AuthSlideshow";
import AssurelyMark from "@/components/brand/AssurelyMark";
import { ArrowLeftIcon } from "@/components/brand/AssurelyIcons";
import ThemeToggle from "@/components/ui/ThemeToggle";
import { buildPageMetadata } from "@/lib/seo";
import styles from "@/components/auth/AuthLayout.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Sign in",
  description:
    "Access your private, consent-gated Assurely health insurance workspace.",
  path: "/sign-in",
  noIndex: true,
});

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <main className={styles.shell} data-auth-shell>
    <section className={styles.visual} aria-label="A clearer way to explore your cover">
      <Link href="/" className={styles.brand} aria-label="Assurely home"><span><AssurelyMark size={30} variant="light" /></span>Assurely</Link>
      <AuthSlideshow />
    </section>
    <div className={styles.divider} data-auth-divider aria-hidden="true" />
    <section className={styles.panel} aria-label="Account access">
      <div className={styles.panelHeader}><Link href="/" className={styles.homeLink}><ArrowLeftIcon size={16} /> Back to home</Link><ThemeToggle /></div>
      <div className={styles.formCenter}>{children}</div>
      <footer className={styles.footer}><span>Clarity before commitment.</span><span>© {new Date().getFullYear()} Assurely</span></footer>
    </section>
  </main>;
}
