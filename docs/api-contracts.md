# API and interface contracts

## Connected workspace integration

`RAI_WORKSPACE_ENABLED=true` installs the OIDC-backed `/workspace` and its strict
owner/session/CSRF-protected `/workspace-api` operations. See the [delivery
integration](s3-delivery-integration.md) for policy flags, storage/deletion semantics,
sync quotas, runtime roles and unverified provider gates. New browser-only POSTs:

| Route                                               | Bounded request                                         | Result                                                                      |
| --------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------- |
| `/workspace-api/connections/begin`                  | `provider:google_drive`, optional owned `connectionId`  | Fixed-provider authorization URL; existing PKCE/consent/session transaction |
| `/workspace-api/projects/:projectId/sources/google` | Project version, connection ID/epoch, candidate file ID | Server-verified permitted selection; no automatic recurring sync            |
| `/workspace-api/projects/:projectId/sources/manual` | Project version, canonical base64 ZIP up to 10 MiB      | Truthful complete/partial manual import; IDs/status only                    |

These source routes require `RAI_SOURCE_ACCESS_ENABLED=true`. Session identity and
stored connection authority determine ownership; the browser cannot submit an owner,
source body, arbitrary provider URL or credential. Existing connection callback URLs
remain fixed. In workspace mode, successful login and provider callbacks return to
`/workspace`. Provider scope is exactly Drive `drive.file`; Picker/live acceptance
is pending. Manual uploads have nullable connection identity, distinct manual mode
and no provider sync. Source-backed workflow rejection is a typed 409
`REVIEW_REQUIRED` or `SOURCE_UNAVAILABLE`, including on the ordinary REST boundary.

## Remote MCP OAuth mode

Opt-in `RAI_MCP_ENABLED=true` adds stateless Streamable HTTP `POST /mcp`, protected-resource
metadata at `/.well-known/oauth-protected-resource[/mcp]`, and browser-owned authorization
listing/revocation at `/auth/mcp-authorizations`. The exact resource audience is the HTTPS
origin plus `/mcp`; a separate client allowlist, short-lived signed access tokens and local
account/grant checks protect every private call. Discovery and liveness stay anonymous.
Read/write scopes and challenges are declared per tool. See [hosted MCP](hosted-mcp.md).

## Optional Auth0 browser mode

`RAI_AUTH_MODE=oidc` uses server-side sessions for all private REST routes, never local bearer
fallback. Actor is the persisted internal UUID mapped from validated issuer/subject. Mutations
require the session's CSRF token in `x-csrf-token` and exact Origin. Auth routes are GET
`/auth/login` (optional `signup=1`), GET `/auth/callback`, GET `/auth/session`, POST `/auth/logout`.
Auth0 Universal Login owns registration, social/email authentication and account recovery.
Logout invalidates RAi's session and returns the provider logout URL when available. No token
issuance or review-proof endpoint is added. See [setup](auth0-setup.md) and [identity ADR](adr/ADR-0009-managed-identity-connections.md).

Browser-only connection routes: GET/POST `/v1/connections`, GET `/v1/connections/:id`, POST
`/v1/connections/:id/disconnect`, DELETE `/v1/connections/:id`, and the authenticated GET OAuth
callback `/v1/connections/callback/:provider`. POST begin requires provider, explicit
`consentVersion: research-connections-v1` and optional owned connectionId for reconnect.
Safe responses omit credentials/ciphertext; status distinguishes expired, reconnect_required,
revoking and revoked. Disconnect disables local access first; `providerRevocation: pending`
means remote revocation needs a retry. `not_attested` is no assertion of provider-side success.
Deletion requires local revocation with no pending provider retry material. No live adapters
are registered until #43–45; unsupported begin returns WORKFLOW_UNAVAILABLE, not mock success.
Credential decryption and rotation remain server-only methods, never model tools.

## Existing local development mode

The installed Scout workflow and owned run/presentation/feedback/delete operations are
specified in [Scout platform](scout-platform.md). Scout uses a versioned multi-provider
usage ledger; existing workflows retain their per-call usage DTOs and operation limits.

Health/readiness remain public: GET /health returns 200 {"status":"ok","service":"rai"}.
GET /ready performs bounded SELECT 1 and returns 200 {"status":"ready"} or
503 {"status":"not_ready","code":"DB_UNAVAILABLE"}. It does not verify migrations or providers.

Private REST calls require Authorization: Bearer <local token> mapped by trusted RAI_AUTH_TOKENS
configuration to a UUID subject. No owner/user/principal field is accepted from a request.
Absent credentials fail closed with 401. Unknown routes use sanitized 404 NOT_FOUND.
x-correlation-id accepts [A-Za-z0-9._-]{1,64}; otherwise a fresh UUID is used.
Private authenticated requests also return a fresh x-run-id. Never put secrets in these IDs.

| REST                                                | MCP tool           | Input / result                                                                                |
| --------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------- |
| POST /v1/projects                                   | rai_project_create | Profile → project, HTTP 201                                                                   |
| GET /v1/projects?limit=20&after=UUID                | rai_project_list   | Owner-filtered cursor page                                                                    |
| GET /v1/projects/:projectId                         | rai_project_get    | Owned project; foreign and absent IDs both 404                                                |
| PUT /v1/projects/:projectId                         | rai_project_update | Full profile + expectedVersion → incremented version                                          |
| POST /v1/projects/:projectId/radar                  | rai_research_radar | mode offline/live, limit → evidence-backed recommendations                                    |
| POST /v1/projects/:projectId/emails/import          | rai_email_import   | authorized:true, eml → normalized email/triage/duplicate flag                                 |
| POST /v1/projects/:projectId/drafts                 | rai_reply_draft    | emailId, expectedProjectVersion, mode pretrained/offline_template → pending draft             |
| POST /v1/projects/:projectId/drafts/:draftId/review | rai_draft_review   | expectedProjectVersion, contentHash, decisionId, decision, humanReviewToken → internal review |

Radar keyword baseline `radar-keyword@1` is installed in `src/composition.ts`. Results always include
`retrieval: { status: 'complete' | 'partial', warnings: [...] }`. The additive field remains optional
in the shared DTO for compatibility. Complete requires no warnings; partial requires at least one
static warning code. Usable partial evidence remains available and must be displayed as partial.
Scoring, query construction and limits are documented in [Radar baseline](radar.md).

MCP additionally exposes rai_health. It passes IDs as input fields instead of route parameters.
MCP actor comes only from RAI_MCP_TOKEN at trusted process launch. Each actor needs a separate
process/credential; a shared stdio process cannot select a user from tool input.
MCP errors have isError:true and sanitized JSON text; successful structuredContent follows the same DTO.
Health-only factory construction remains available for isolated foundation tests.

Project operations, authorized EML import, Radar, drafting and review are installed in production composition.
They never present fixtures as live results. No send/delete/external-document edit tool exists.

## Project example

```json
{
  "title": "Synthetic microscopy",
  "aims": [
    {
      "text": "Segment cells",
      "source": {
        "kind": "fixture",
        "reference": "synthetic:aims",
        "recordedAt": "2026-10-10T00:00:00Z"
      }
    }
  ],
  "methods": [
    {
      "text": "Computer vision",
      "source": {
        "kind": "fixture",
        "reference": "synthetic:methods",
        "recordedAt": "2026-10-10T00:00:00Z"
      }
    }
  ],
  "keywords": [
    {
      "text": "microscopy",
      "source": {
        "kind": "fixture",
        "reference": "synthetic:keywords",
        "recordedAt": "2026-10-10T00:00:00Z"
      }
    }
  ],
  "context": []
}
```

Results add id, ownerId, version, createdAt and updatedAt. A source claim is not independently
verified truth. Accepted source kinds: manual, document, openalex, eml, fixture.
Source URLs must be HTTP(S) without embedded credentials; profile submission never fetches a URL.
Strict Zod DTOs and limits are authoritative in src/domain/project-profile/contracts.ts and
src/workflows/contracts.ts. Private REST bodies are capped at 512 KiB; EML text also has a
256,000-character contract limit. Raw text remains data, never authority. No attachments execute.
The importer additionally enforces a 256,000 UTF-8 byte limit and the supported MIME profile in [EML imports](email-import.md).

EML results add `projectMatch: { matched, signals }`, where each signal identifies a project field,
index, exact shared terms and fact provenance where available. The `usage.provider` enum now includes
`deterministic_eml`; local triage reports zero model tokens/cost because it invokes no model.
The existing email DTO is preserved. Migration 0002 adds owned message storage and explicit authorized
project associations. Jiany reviewed and merged these in PR #14. New draft/review migration 0003 and
the retrieval/internal_review contract additions still require integration PR review.

## Errors and lifecycle

Application failures return {"status":"error","code":"CONSTANT_CODE"} without exception strings.
UNAUTHORIZED 401; INVALID_INPUT 400; PROJECT_NOT_FOUND/EMAIL_NOT_FOUND/DRAFT_NOT_FOUND 404;
VERSION_CONFLICT/STALE_PROJECT/APPROVAL_INVALID/APPROVAL_REPLAYED 409;
WORKFLOW_UNAVAILABLE 501; OUTPUT_INVALID 502; PROVIDER_UNAVAILABLE/RATE_LIMITED 503;
OPERATION_TIMEOUT 504; OPERATION_CANCELLED 408; INTERNAL_ERROR 500.
Framework parsing errors remain REQUEST_ERROR with their safe 4xx status.
Caller cancellation/deadline bounds the response and signals delegates; noncooperative work
cannot be forcibly killed. PostgreSQL query/statement deadlines remain independently bounded.
A timed-out write may already have committed; inspect state before retrying.

Delegates must check owned email/draft references and atomically enforce approval rules.
Platform validates output schemas, project identity/version, mode/provider consistency,
draft content SHA-256 and review result binding, then rechecks the current profile.
A post-run check cannot undo a provider's transaction; approval validation must happen in that transaction.
The PostgreSQL review repository now locks project/draft/proof rows and consumes the proof with the
decision atomically. `usage.provider: internal_review` reports zero model tokens/cost. Neither REST
nor MCP can issue a proof; the trusted terminal command performs that step after displaying the draft.
See [workflow review](workflow-review.md).
Sources and explanations remain untrusted. No adapter evaluates instructions or runs external code.

Run telemetry includes operation, timing, outcome and safe error codes. Provider usage is recorded
only when returned and validated; absent counts/cost are unknown. Model/source references are hashed
in operational logs; readable provenance stays in authorized results. Adapter retry count zero means
the adapter made no retry, not that a future connector made no retries.

Existing DecisionStrategy, EvaluationCase/Result, MetricResult, MetricsRecorder and ReadinessProbe
remain available; synthetic evaluation is unrelated to claims of task performance.

## Paper provider

`src/connectors/papers.ts` defines a shared live/offline `PaperProvider.search({ signal }, { query, limit })`.
Results reuse `paperSchema` and `usageSchema` unchanged, with explicit retrieval status, warnings,
publication-date metadata and fault/latency counters. This is a provider contract for Radar, not a
new HTTP/MCP endpoint or a ranking result. See [OpenAlex](openalex.md) for budgets and integration.
