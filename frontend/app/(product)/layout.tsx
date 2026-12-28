import type { Metadata } from "next";
import ProductNav from "@/components/product/ProductNav";
import { accessToken, workspaceAccountId } from "@/lib/server-session";
import Link from "next/link";
import styles from "./Recovery.module.css";
import { redirect } from "next/navigation";
import AccountBoundary from "@/components/auth/AccountBoundary";
import { buildPageMetadata } from "@/lib/seo";
export const dynamic = "force-dynamic";
export const metadata: Metadata = buildPageMetadata({
  title: "Private Workspace",
  description:
    "Private, consent-gated workspace for health insurance policy clarity, clause inspection, and advisor review preparation.",
  path: "/workspace",
  noIndex: true,
});
export default async function ProductLayout({ children }: { children: React.ReactNode }) {
  let token: string | undefined;
  try { token = await accessToken(); }
  catch {
    return <main className={styles.recovery} aria-labelledby="account-recovery-title">
      <p className={styles.label}>ASSURELY · PRIVATE WORKSPACE</p>
      <h1 id="account-recovery-title">Account access is unavailable</h1>
      <p>We couldn’t verify secure sign-in right now. You can explore a public sample without sharing personal or health details.</p>
      <div className={styles.actions}>
        <Link href="/sign-in">Go to sign in</Link>
        <Link href="/#policy-decoder">Explore a sample</Link>
      </div>
      <Link className={styles.home} href="/">Back to Assurely</Link>
    </main>;
  }
  if (!token) redirect("/sign-in");
  const accountId = await workspaceAccountId(token);
  return <AccountBoundary accountId={accountId}><div className="reference-site product-site"><ProductNav legacySignedIn={Boolean(accountId)} /><main>{children}</main></div></AccountBoundary>;
}
