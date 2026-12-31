import type { Metadata } from "next";
import Link from "next/link";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import { ArrowRightIcon } from "@/components/brand/AssurelyIcons";
import GrassFooter from "@/components/ui/GrassFooter";
import styles from "./not-found.module.css";

export const metadata: Metadata = {
  title: "Page not found — Assurely",
  description: "The requested Assurely page could not be found.",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand}>
          <AssurelyMark size={28} animated />
          <span>Assurely</span>
        </Link>
      </header>

      <section className={styles.content} aria-labelledby="not-found-heading">
        <p className={styles.kicker}>
          <span aria-hidden="true" />
          Error 404 · Clause missing
        </p>
        <p className={styles.code} aria-hidden="true">
          404
        </p>
        <h1 id="not-found-heading" className={styles.title}>
          This page isn&apos;t in the <em>policy file.</em>
        </h1>
        <p className={styles.body}>
          The address may have moved, or the page may no longer exist. Return to the home page to
          explore health-insurance clauses, or open your private workspace.
        </p>
        <div className={styles.actions}>
          <Link href="/" className={styles.primary}>
            Back to home
            <ArrowRightIcon size={16} aria-hidden="true" />
          </Link>
          <Link href="/workspace" prefetch={false} className={styles.secondary}>
            Open workspace
          </Link>
          <Link href="/guides" className={styles.textLink}>
            Browse clause guides
          </Link>
        </div>
      </section>

      <div className={styles.meadow}>
        <GrassFooter />
      </div>
    </main>
  );
}
