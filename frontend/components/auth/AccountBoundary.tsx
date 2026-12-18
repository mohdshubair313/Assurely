"use client";
import { useUser } from "@clerk/nextjs";
import { clerkConfigured } from "@/lib/auth-config";

function SessionBoundary({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, user } = useUser();
  // Reset private client state on account change; backend remains authoritative.
  if (!isLoaded) return <p role="status">Checking account access…</p>;
  if (!isSignedIn) return <section className="reference-container py-12" role="status">
    <h1 className="text-xl font-semibold">Your account session needs attention</h1>
    <p className="my-4">Sign in again to continue to your private workspace.</p>
    {/* A full document navigation lets Clerk initiate a fresh handshake. */}
    {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
    <a className="underline" href="/sign-in">Go to sign in</a>
  </section>;
  return <div key={user.id}>{children}</div>;
}

export default function AccountBoundary({ children }: { children: React.ReactNode }) {
  return clerkConfigured ? <SessionBoundary>{children}</SessionBoundary> : children;
}
