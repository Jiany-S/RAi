# Auth0 setup for RAi

RAi is a Fastify backend, so the supplied Next.js quickstart is configuration context,
not a request to replace this application with a Next.js sample. The adapter uses the official
Auth0 SDKs and RAi's PostgreSQL sessions. No password form or password database is implemented
in RAi. The browser workspace itself remains #46.

## Your local application

The supplied public configuration identifies a Regular Web Application with
`client_secret_post`. Keep these Auth0 Dashboard settings:

- Allowed Callback URLs: `http://localhost:3000/auth/callback`.
- Allowed Logout URLs: `http://localhost:3000/`.
- Enable the intended database/email, Google and Microsoft connections for this application.
  A Microsoft university account can require institutional consent. Do not assume all
  social connections are already configured from creating the application.

Prepare a separate private file using the public identifiers shown in your Auth0 Dashboard:

```sh
pnpm auth:prepare --domain YOUR_TENANT.auth0.com --client-id YOUR_PUBLIC_CLIENT_ID
```

The helper creates ignored, owner-only `.env.auth`, generates a random `AUTH0_SECRET`, and
reuses the existing local `DATABASE_URL` inside the process without printing it. It does not
modify `.env` or `.env.review`, copy development bearer tokens, or overwrite an existing file.
Open `.env.auth` locally and replace `AUTH0_CLIENT_SECRET=REPLACE_IN_LOCAL_EDITOR` with the
real secret from the Dashboard. Never paste the secret, generated key, or file into chat/Git.
Check the database URL locally; if no local configuration existed, its password is a placeholder.

With your intended local database running, explicitly apply migrations and start the app:

```sh
pnpm db:migrate:auth
pnpm dev:auth
```

Then open `http://localhost:3000/auth/login?signup=1` to register, or `/auth/login` to sign in.
The callback returns to `/auth/session`, which shows the internal user UUID and a CSRF token.
It never returns provider tokens. The initial root page lists the available auth routes.
Password recovery stays in Auth0 Universal Login. Test each intended connection and recovery
with accounts you are authorized to use; two different users must remain isolated.

Logout is a POST to `/auth/logout`, with Origin `http://localhost:3000` and the current
`x-csrf-token` from `/auth/session`; browser fetch must include cookies. Its JSON result contains
the Auth0 logout redirect when available. Navigate there to clear the provider's login session.
RAi invalidates the local session before trying to construct the provider redirect.

## Staging and acceptance

Existing local projects do not transfer automatically. If needed, a trusted administrator
first verifies the person and their legacy owner outside RAi and has that person sign in once
through Auth0. Stop both the old local bearer server and the Auth0 web server/workers before
adoption; an in-flight request must not create records for the temporary new UUID. Before the new account creates
projects/connections, run the operator-only CLI with the already-authenticated subject,
current internal UUID and exact legacy owner confirmation:

```sh
pnpm identity:adopt --subject VERIFIED_PROVIDER_SUBJECT --current-user NEW_UUID --legacy-owner LEGACY_UUID --confirm-legacy-owner LEGACY_UUID --services-stopped
```

The CLI refuses an existing/claimed legacy user, wrong identity mapping, multiple identities,
or a new account that already owns projects/connections. It preserves the legacy project owner
UUID and all project/version/content records, retires the temporary new user UUID and revokes
that user's sessions. Sign in again after adoption. There is no public adoption endpoint.
This administrative check is not independent evidence of the person's ownership; verification
is the operator's responsibility. No actual user adoption is performed by this implementation.

The HTTP cookie exception is restricted to explicit local development at exactly
`http://localhost:3000`, listening on loopback. Staging/production require a canonical HTTPS
`APP_BASE_URL`/`RAI_PUBLIC_ORIGIN`, exact HTTPS callback/logout registration and secure host-only
cookies. Do not reuse local keys, client secrets, test databases or the local bearer-token mode.
Use a dedicated staging application/tenant and approved test accounts.

The implementation and offline tests are not live acceptance. Record real Google/Microsoft/email
registration/login/recovery/logout, account disabling and two-user ownership tests before closing #40.
Provider connection refresh/revocation tests for #41 require real connector adapters (#43–45).
The production registry intentionally has none until those adapters are implemented.

Sources: [Auth0 Fastify SDK](https://github.com/auth0/auth0-fastify),
[Auth0 core SDK](https://github.com/auth0/auth0-auth-js),
[Node SDK compatibility API](https://auth0.github.io/node-auth0/index.html).
