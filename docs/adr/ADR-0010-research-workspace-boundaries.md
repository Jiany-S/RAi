# ADR-0010: Browser workspace and reviewed project memory

Status: proposed integration boundary for #46/#47; independent implementation is testable.

Use a same-origin browser client with native TypeScript/DOM modules and the existing
Fastify services. The browser has a separate DOM typecheck; the existing TypeScript
compiler checks it and emits its small client module during build. No frontend runtime,
bundler, separate application backend or queue service is required. Playwright 1.64.1
is an exactly pinned development dependency for actual Chromium browser automation.

Render untrusted text through DOM text nodes, with a restrictive CSP and no inline
script, HTML insertion or remote assets. Browser API state and CSRF tokens live only
in memory; authentication belongs to #40's server-side session adapter. Cancellation
and generation checks prevent a prior view/account response from repopulating private
UI. Mutation requests require the configured exact Origin and session-bound CSRF token.
Logout clears the private UI immediately and reports failure to confirm server logout.

The workspace route registrar requires an explicit `WorkspaceBackend`; it does not
use the development bearer authenticator or synthesize sessions. It is not installed
in production composition while #40/#41/#43/#44 are absent. Live installations require
HTTPS and an adapter checking current account status/scopes/ownership for every request.
Backend operations must honor cancellation and recheck source authority before consequential
dispatch/commit. The outer request deadline bounds even a noncooperative adapter response.

An explicit loopback-only fixture entry point supports development and browser CI.
It offers fictional users/documents, ephemeral in-memory records and synthetic workflow
outputs, labeled throughout. Its temporary HttpOnly/SameSite cookie is not managed
identity. Browser CI launches it with OS essentials only, excluding operator/provider
credentials. No fixture flag exists in the production main/composition configuration.

Project memory uses injected selected-source authority and an atomic repository unit
of work. PostgreSQL locks the owned project and asks the source adapter to lock current
account/connection/selection/document authority in the same transaction. Extraction is
bounded and deterministic; it cannot mutate profiles. Explicit review records a decision
and updates the current profile atomically, preserving source/inference distinctions,
rejections and historical versions. Retrieval filters owned accepted facts and checks
current source availability. There is no vector database, automatic model dispatch or
change to frozen evaluation strategies/data.

The storage SQL is a proposal outside the applied migration directory. Jiany must
integrate generated SQL/snapshot/journal with shared user/document tables, composite
foreign keys, deletion policy and lock order. Disposable integration tests exercise the
proposal plus a clearly synthetic selected-source authority, not real provider integration.
Runtime installation remains disabled until that migration and authority review land.

Consequences: independent frontend/domain/storage work can be reviewed now, while live
identity, document selection, synchronization and hosted acceptance remain explicit
dependencies. Native DOM modules keep the current build small; complex future component
requirements may justify a separately reviewed framework migration. Passing fixture tests
cannot close real-provider or two-user hosted acceptance criteria.
