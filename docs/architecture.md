# Architecture

The [Sprint 3 delivery integration](s3-delivery-integration.md) adds the live OIDC
workspace backend, shared locked document-to-memory authority and a separately
started opt-in sync worker. Source access defaults off; a configured Google adapter
is registered only behind that gate. Generating proposals never accepts facts, and
REST/MCP workflows recheck current accepted source bindings before and after work.

Hosted delivery adds an explicitly enabled Streamable HTTP `/mcp` boundary with one server
and transport per request, OAuth resource discovery, validated access-token scopes and a
durable local authorization floor. It shares the existing owned platform services and never
fixes a remote actor at process startup. Browser sessions remain separate from MCP tokens;
stdio stays local. Schema/runtime-role readiness and separate migration/web/worker/review
capabilities support deployment. See [hosted MCP operations](hosted-mcp.md).

Sprint 3 adds opt-in Auth0 browser identity and encrypted connected-account infrastructure;
see [ADR-0009](adr/ADR-0009-managed-identity-connections.md) and [local setup](auth0-setup.md).
Hosted browser authentication uses PostgreSQL sessions and internal UUIDs. Explicit local mode
preserves the existing bearer-token and stdio development paths. Real provider acceptance and
remote Streamable HTTP MCP remain separately gated; the default live connector registry is empty.

Scout is installed through the same workflow registry, composition and REST/MCP
adapters. The core remains transport independent. Migration 0004 adds the owned durable
lifecycle store; `src/scout/service.ts` awaits its required writes separately from the
best-effort Pino sink. Atomic final version checks, historical stale reads, per-attempt
usage and explicit display/feedback semantics are specified in [Scout platform](scout-platform.md).

RAi is a TypeScript/Node 24 modular monolith with PostgreSQL and an explicit pg-boss factory.
No queue worker or schedule starts automatically. MCP is an adapter.

REST / local MCP → shared platform → owned project service → repository → Drizzle/PostgreSQL.
The platform also dispatches injected WorkflowBindings after authentication, strict validation
and project ownership checks. EML import, Radar, drafting and transactional review are installed.
Domain/workflow contracts do not import Fastify, MCP SDK, Pino or provider clients.

Project rows contain UUID id/owner, a versioned JSONB fact snapshot and timestamptz fields.
Each fact includes source provenance; an owner/id index supports scoped pagination.
A single atomic update predicate checks owner/id/version. This keeps a small profile consistent
without graph storage or a new database. Submitted source claims remain untrusted data.

HTTP derives actor from a local per-user credential mapping. Local MCP uses a credential selected
at process launch, never a model-provided identity. Health is public; private calls fail closed.
This is local development authentication; institutional OAuth/TLS/remote MCP remain deferred.

Both production entry points validate config before constructing services. They use the same
composition root and PostgreSQL repository; no production in-memory fallback exists.
HTTP logs omit URLs, headers, bodies and exception messages. MCP writes protocol to stdout and
metadata to stderr. Signals and MCP EOF close services/pool with a shutdown deadline.
Readiness is bounded SELECT 1 and does not prove schema/provider readiness. Migrations are explicit.

## Workflows and human control

Amir owns normalized OpenAlex retrieval and authorized EML parsing/triage.
Jad owns deterministic Radar relevance and optional pretrained drafting/internal human review.
Shared DTOs, provider modes, usage and injectable functions live in src/workflows/contracts.ts.
Jiany coordinates sequential migrations and composition after reviewed teammate PRs.

OpenAlex retrieval now implements the transport-independent PaperProvider in src/connectors/papers.ts,
using the existing shared Paper and usage DTOs. The live client and offline fixture provider share
normalization. Exact publication dates live in provider metadata because the Paper DTO exposes year.
The connector has no database, model or scheduler. Shared composition injects it into Radar
with explicit live/offline providers. See [OpenAlex](openalex.md).

Authorized EML import lives in src/email and is shared by REST/local MCP through production composition.
Bounded MIME preflight plus MailParser decoding yields untrusted subject/body; deterministic triage
reports field signals and source-backed project matches. A PostgreSQL transaction locks the owned
project, verifies its version, deduplicates normalized sender/message/content identity within the
owner, and records an explicit authorized project/email association. Composite foreign keys prevent
cross-owner associations. No production memory fallback, mailbox client or send operation exists.
See [EML imports](email-import.md) for the supported format, identity and attestation semantics.

Platform operations carry fresh run IDs/correlation IDs and cancellation deadlines.
Retries/backoff/fallback belong to the provider within that deadline; malformed output is rejected.
Long-running results are rejected when project versions change. Provider writes must enforce
version/ownership atomically themselves. Review proofs must bind actor/project/draft/content/version,
expiry and consumed state; agent tool calls cannot establish human intent. No send capability exists.
Untrusted emails/abstracts/model output cannot change policy, identity, tools or approval.

Drafts persist with the generating profile version, exact content hash, mode, usage and 24-hour expiry.
The trusted interactive review CLI optionally edits the pending text, invalidates old proofs and displays
the exact content before a human choice. It issues a 15-minute proof bounded by draft expiry and records
the decision; no token issuance API/tool exists. PostgreSQL review locks project (share), draft (update),
then proof (update), validates all bindings and atomically consumes the proof and updates the draft.
Unique owner/decision constraints also resolve races across drafts. See [workflow review](workflow-review.md).

Metadata includes real elapsed time, outcomes, errors, validated optional usage/cost and hashes of
model/source references. There is no telemetry backend, trained model or measured research quality.
The four-case synthetic evaluation is preserved. See sprint-1.md for dependencies and evidence gaps.
