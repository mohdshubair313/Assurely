"use client";
import Link from 'next/link';
import { Button, ButtonLabel } from '@/components/createui/button';
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from '@/components/createui/inline-alert';
import styles from './AuthLayout.module.css';
import { SignIn, SignUp, SignOutButton, useUser } from '@clerk/nextjs';
import { authMode, clerkConfigured } from '@/lib/auth-config';

function ClerkAuthForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const { isLoaded, isSignedIn } = useUser();
  if (!isLoaded) return <div role="status" aria-live="polite" aria-busy="true" className="flex flex-col gap-3.5 py-2">
    <span className="sr-only">Checking account access…</span>
    <span aria-hidden="true" className="assurely-skeleton h-11 w-full rounded-xl" />
    <span aria-hidden="true" className="assurely-skeleton h-11 w-full rounded-xl" />
    <span aria-hidden="true" className="assurely-skeleton h-11 w-full rounded-full" />
  </div>;
  // An already signed-in browser may reach this page when server verification
  // fails. Mounting Clerk's sign-in UI would automatically send it back again.
  if (isSignedIn) return <section aria-label="Account session recovery">
    <p role="status" className={styles.intro}>Your browser has a signed-in session. If the workspace did not open, retry once or sign out and sign in again.</p>
    <div className="flex flex-col gap-3">
      <Button asChild variant="primary" appearance="solid" size="xl"><a href={mode === 'sign-up' ? '/intake' : '/workspace'}><ButtonLabel>{mode === 'sign-up' ? 'Continue to household setup' : 'Continue to workspace'}</ButtonLabel></a></Button>
      <SignOutButton redirectUrl="/sign-in"><Button variant="primary" appearance="outline" size="xl"><ButtonLabel>Sign out and try again</ButtonLabel></Button></SignOutButton>
    </div>
  </section>;
  return mode === 'sign-in'
    ? <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" forceRedirectUrl="/workspace" />
    : <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" forceRedirectUrl="/intake" />;
}

export default function AuthForm({ mode, unavailable = false }: { mode: 'sign-in' | 'sign-up'; unavailable?: boolean }) {
  return <div className={styles.formContent} data-auth-mode={mode}>
    <h1 className={styles.title}>{mode === 'sign-up' ? 'Create your account' : 'Welcome back'}</h1>
    <p className={styles.intro}>{mode === 'sign-up' ? 'Create a private account — after registration, you’ll begin with a quick household setup before any comparison.' : 'Sign in to return to your private workspace.'}</p>
    {unavailable && <div className={styles.notice}><InlineAlert variant="info" appearance="soft" layout="horizontal">
      <InlineAlertContent><InlineAlertDescription>Sign-in could not be completed. Please try again.</InlineAlertDescription></InlineAlertContent>
    </InlineAlert></div>}
    {clerkConfigured ? <ClerkAuthForm mode={mode} />
      : authMode === 'legacy_oidc' ? <form action="/api/auth/sign-in" method="post">
      <Button type="submit" variant="primary" appearance="solid" size="xl" className="w-full"><ButtonLabel>Continue with your account</ButtonLabel></Button>
    </form> : <p role="status">Account access is awaiting secure provider configuration.</p>}
    <p className={styles.privacy}>Your account password stays with your identity provider.</p>
    <p className={styles.privacy}>Signing in does not grant consent to process health details, save profiles, record audio or share data with a voice vendor.</p>
    <div className={styles.previewPath}><span className={styles.previewRule} aria-hidden="true" /><p>Explore without signing in.</p><Link href="/how-it-works">See how Assurely works ↗</Link></div>
  </div>;
}
