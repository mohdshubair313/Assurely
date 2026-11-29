# Clerk live authentication audit — 2026-11-29

The owner reported an error on the live URL and indicated that the backend may
not have been deployed. Read-only requests to the public site confirm a frontend
Clerk configuration problem before a successful sign-in can occur. A missing
backend also prevents protected application operations, but deploying it alone
will not enable the currently missing sign-in widget.

## Live observations

| Request | Observed result |
|---|---|
| `https://assurely.shubair.in/sign-in` | HTTP 200; renders the secure-provider-configuration placeholder instead of the Clerk sign-in widget. No external Clerk script appears in the returned HTML. |
| `https://assurely.shubair.in/sign-up` | HTTP 200; same provider-configuration placeholder. |
| `https://assurely.shubair.in/workspace` | HTTP 200; renders an account-access-unavailable page. |
| `https://assurely.shubair.in/api/backend/me` | HTTP 503; returns the gateway's generic unavailable response. |

The placeholder is selected by `frontend/components/auth/AuthForm.tsx:17` when
`clerkConfigured` is false and the application is not in the explicit legacy
mode. `frontend/lib/auth-config.ts:3` derives that boolean from
`NEXT_PUBLIC_AUTH_PROVIDER=clerk` and a nonempty
`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`.

The rendered deployment is therefore consistent with a missing or incorrectly
scoped publishable key at build time, an incorrect provider value, or an older
build made before those values were supplied. The exact Vercel environment
variables, build logs and deployed source revision were not inspected.

The frontend's `accessToken()` also requires server-only `CLERK_SECRET_KEY`.
Its configuration error occurs before any custom backend request. The gateway
can likewise produce its observed 503 before attempting an upstream connection;
that response alone does not prove which backend URL is configured or whether
a deployed backend exists. No authenticated browser session was available.

## Private local configuration checks

These observations concern the host files, not the live deployment:

- Backend and frontend explicitly select Clerk. The publishable and secret keys
  agree across the two local configurations; the publishable instance matches
  the configured issuer. Values were compared privately and not printed.
- The issuer's public JWKS returned HTTP 200. Read-only Clerk Backend API
  `GET /v1/instance` and `GET /v1/jwks` returned HTTP 200; the latter matches the
  public instance's RSA signing key. This confirms working local development
  credentials, not successful user-session login or production configuration.
- The instance is a development instance. The local authorized party is exactly
  `http://localhost:3000`; no audience is configured, as intended for standard
  Clerk session tokens. The backend's auth configuration validator accepts it.
- Next's own environment loader confirms no frontend `BACKEND_GATEWAY_TOKEN`.
  The backend has a strong gateway token, so the two are not configured alike.
  Development mode with tunnel ingress disabled bypasses this ingress check;
  staging/production require the shared credential. The production Next gateway
  itself rejects a missing/short credential before forwarding the request.
- Local admin, advisor, policy-reviewer and publisher UUID allowlists are empty.
  Customers cannot gain those permissions by signing in or editing Clerk
  metadata. This is the configured authorization policy, not an ordinary
  customer-login defect. The deployed allowlists are unknown.
- Local ports 3000, 8000, 8080 and 5432 were not listening. No service was started.

## Required deployment configuration

1. In Vercel's Production environment, set
   `NEXT_PUBLIC_AUTH_PROVIDER=clerk`, the intended production instance's
   `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, server-only `CLERK_SECRET_KEY`, and
   `APP_ORIGIN=https://assurely.shubair.in`. Complete the production instance's
   domain/DNS setup in Clerk. Rebuild/redeploy the frontend after public-variable
   changes; editing the local `.env.local` does not configure Vercel.
2. Deploy the backend with its required database/cache services and the reviewed
   migration process. Configure `AUTH_PROVIDER=clerk`, the same production
   instance's exact `AUTH_ISSUER` and matching `AUTH_JWKS_URL`, and
   `AUTH_AUTHORIZED_PARTIES=["https://assurely.shubair.in"]`. Standard session
   tokens need no custom `AUTH_AUDIENCE`. The production verifier deliberately
   rejects development `.clerk.accounts.dev` issuers.
3. Set Vercel `BACKEND_URL` to the verified backend HTTPS origin and configure
   the same strong server-only `BACKEND_GATEWAY_TOKEN` on frontend and backend.
   The deployed frontend must not point at its own `127.0.0.1:8000`.
4. Verify actual sign-in, authenticated `/api/backend/me`, consent, case
   ownership, refresh and logout. Provision privileged local UUID allowlists only
   for separately authorized people; sign-in does not grant operator authority.

Existing templates: `deploy/vercel.env.example` and
`deploy/backend.env.example`. No deployment, credential change, account creation,
role grant, schema adjustment or graph-routing change was made in this audit.

## Verification and limits

- Focused Clerk, advisor authorization and tunnel-boundary suite: **60 passed**.
  Receipt: `artifacts/clerk-auth-audit-supported-unit-20261129.xml`.
- An initial broader selection: **83 passed, 22 failed**. All 22 failures occur
  during the profile-route tests' application startup because the existing
  private logging implementation requires POSIX permissions and refuses Windows.
  None reached their auth assertions. This was confirmed from the JUnit failure
  messages; no logging protection was bypassed to make tests pass. Receipt:
  `artifacts/clerk-auth-audit-unit-20261129.xml`.
- The supported 60-test run overlaps the initial selection; totals are not added.
  Tests used the credential-free offline runner and synthetic RSA/session data.
- No real signed-in user, production Clerk key, production database, deployed
  environment configuration or complete authenticated journey was verified.

Official references consulted on 2026-11-29:
[Clerk Next middleware](https://clerk.com/docs/reference/nextjs/clerk-middleware),
[session verification](https://clerk.com/docs/guides/sessions/manual-jwt-verification),
[instance GET](https://clerk.com/docs/reference/backend/instance/get),
[environment variables](https://clerk.com/docs/guides/development/clerk-environment-variables),
and [production deployment](https://clerk.com/docs/guides/development/deployment/production).
