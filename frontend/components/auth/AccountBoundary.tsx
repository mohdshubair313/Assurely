"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { setWorkspaceAccount } from "@/lib/workspace-case";
import { useUser } from "@clerk/nextjs";
import { clerkConfigured } from "@/lib/auth-config";
import { WorkspaceSkeleton } from "@/components/ui/Skeleton";

const WorkspaceAccount = createContext<string | null>(null);
export function useWorkspaceAccount() { return useContext(WorkspaceAccount); }

function ScopedAccount({ accountId, children }: { accountId: string | null; children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const changedAccount = setWorkspaceAccount(accountId);
    if (changedAccount) {
      const url = new URL(window.location.href);
      url.hash = "";
      window.history.replaceState(null, "", url);
    }
    queueMicrotask(() => setReady(true));
    return () => { setWorkspaceAccount(null); };
  }, [accountId]);
  return ready ? <WorkspaceAccount.Provider value={accountId}>{children}</WorkspaceAccount.Provider> : <WorkspaceSkeleton label="Preparing your workspace…" />;
}

function SessionBoundary({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, user } = useUser();
  // Reset private client state on account change; backend remains authoritative.
  if (!isLoaded) return <WorkspaceSkeleton label="Checking account access…" />;
  if (!isSignedIn) return <section className="reference-container py-12" role="status">
    <h1 className="text-xl font-semibold">Your account session needs attention</h1>
    <p className="my-4">Sign in again to continue to your private workspace.</p>
    {/* A full document navigation lets Clerk initiate a fresh handshake. */}
    {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
    <a className="inline-flex min-h-11 items-center rounded underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA9D8]" href="/sign-in">Go to sign in</a>
  </section>;
  return <ScopedAccount key={user.id} accountId={user.id}>{children}</ScopedAccount>;
}

export default function AccountBoundary({ children, accountId = null }: { children: React.ReactNode; accountId?: string | null }) {
  return clerkConfigured ? <SessionBoundary>{children}</SessionBoundary> : <ScopedAccount key={accountId} accountId={accountId}>{children}</ScopedAccount>;
}
