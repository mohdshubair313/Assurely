import TopNav from "@/components/marketing/TopNav";
import ProductNav from "@/components/product/ProductNav";
import { accessToken } from "@/lib/server-session";
import Link from "next/link";
import styles from "./Recovery.module.css";
import { redirect } from "next/navigation";
import AccountBoundary from "@/components/auth/AccountBoundary";
export const dynamic = "force-dynamic";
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
  return <AccountBoundary><div className="reference-site product-site"><TopNav /><ProductNav /><main>{children}</main></div></AccountBoundary>;
}
