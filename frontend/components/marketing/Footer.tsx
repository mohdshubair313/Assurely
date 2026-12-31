import Link from "next/link";
import { AssurelyMark } from "@/components/brand/AssurelyMark";
import { ExternalLinkIcon, GithubIcon, SparkBeaconIcon } from "@/components/brand/AssurelyIcons";
import DitherHorizonFooter from "@/components/ui/DitherHorizonFooter";
import { GITHUB_URL } from "@/lib/site-config";
import styles from "./Footer.module.css";

export default function Footer() {
  return (
    <footer className={styles.footer}>
      <DitherHorizonFooter />
      <div className={styles.footerInner}>
        <div className={styles.footerMain}>
        <div className={styles.brandBlock}>
          <Link href="/" className={styles.brand}>
            <AssurelyMark size={30} animated />
            <span>Assurely</span>
          </Link>
          <p>
            Understand your cover
            <br />
            before life asks for it.
          </p>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.githubCard}
          >
            <span className={styles.githubBadge} aria-hidden="true">
              <GithubIcon size={17} accent="gold" animated />
            </span>
            <span className={styles.githubText}>
              <strong>Interested in contributing?</strong>
              <span>Contribute on GitHub</span>
            </span>
            <ExternalLinkIcon size={14} className={styles.githubArrow} />
          </a>
        </div>
        <nav aria-label="Footer navigation">
          <p className={styles.colTitle}>Explore</p>
          <Link href="/#how-it-works">The journey</Link>
          <Link href="/#policy-decoder">Policy decoder</Link>
          <Link href="/#what-we-compare">What we compare</Link>
          <Link href="/#trust">The evidence</Link>
          <Link href="/#faq">Your questions</Link>
        </nav>
        <nav aria-label="Workspace links">
          <p className={styles.colTitle}>Platform</p>
          <Link href="/how-it-works">How it works</Link>
          <Link href="/guides">Clause guides</Link>
          <Link href="/workspace" prefetch={false}>Open workspace</Link>
          <Link href="/sign-in" prefetch={false}>Sign in</Link>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
            Open source ↗
          </a>
        </nav>
        <div className={styles.footerNote}>
          <span className={styles.star} aria-hidden="true">
            <SparkBeaconIcon size={20} accent="gold" animated />
          </span>
          <span>
            A calmer place
            <br />
            to begin.
          </span>
        </div>
      </div>
        <div className={styles.footerBottom}>
          <span>Health insurance · India</span>
          <span>Design preview · Policy examples are unverified</span>
          <Link href="/workspace" prefetch={false}>Start with your needs ↗</Link>
        </div>
      </div>
    </footer>
  );
}
