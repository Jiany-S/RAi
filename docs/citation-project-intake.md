# Owned citation-project intake

Native selected plain-source preparation can restore one provable literal dependency path when
a host flattens a file or adds a numeric duplicate-name suffix. The tool receipt exposes original
upload names, linked paths and unchanged raw hashes. Ambiguity remains an explicit request for the
original project ZIP or missing files. Original PDF/ZIP and GitHub intake are unchanged. This is
layout recovery, not content repair or source authentication; see [the exact rule](chatgpt-native-manuscript-files.md).

Current extension: [hosted review v3](citation-review-hosted-journey.md) adds gap evidence, strict
support proposals, previews, authenticated browser decisions and saved reports. Earlier paragraph-
only v2 descriptions below are retained component history. Actual-account and native-file
acceptance, whole-PDF review and #144's private/cited-source composition remain separate gates.

This is the first implemented account/project slice of [the product plan](citation-review-product-plan.md).
It persists selected PDF/source-ZIP uploads under an authenticated RAi account and prepares bounded,
located text. Ready/partial source-ZIP snapshots can also start bounded, process-local paragraph
review. PDF snapshots remain text retrieval only in this bridge. ChatGPT remains the reasoning host;
the server invokes no model and requires no user AI API key.

Actual ChatGPT OAuth and native-file handoff, authenticated researcher decisions, saved review
reports, PDF semantic review, ZIP root selection, and connected GitHub/Overleaf remain acceptance gates.
This slice alone does not complete #148, #149, or #150 or establish semantic review quality.

## Start the intake server

Use Node 24+ and pnpm 10.32.1. Provide PostgreSQL and private identity configuration, apply migrations
with the migration role, then run:

```sh
pnpm projects:migrate
pnpm projects:dev
# Or, after pnpm build, with environment supplied by the deployment:
pnpm projects:start
```

For a disposable local database, copy `config/citation-projects.env.example` to ignored
`.env.citation-projects`, replace the example password and identity/key placeholders, and run
`docker compose --env-file .env.citation-projects up -d postgres` before migrating. Compose's
default `.env` belongs to the historical platform; pass the current environment file explicitly.
Production uses a separately provisioned database and the restricted runtime login below.

`projects:dev` loads the ignored `.env.citation-projects`; `projects:start` reads its process environment. Both launch
`src/citation-projects/main.ts`, separate from the historical platform `main` and the local
`review:mcp`/`demo:review` entry points. Do not use the historical `legacy:auth:init` local-token flow for this
server. Startup rejects `RAI_AUTH_TOKENS`, `RAI_MCP_TOKEN`, `RAI_REVIEW_TOKEN`, and operator review
credentials. The browser and MCP use the existing managed identity system instead.

| Setting                                                           | Intake behavior                                                                                                                                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                                                    | Required PostgreSQL connection; raw assets use private `bytea`, with no object-storage service.                                                                          |
| `RAI_PUBLIC_ORIGIN`                                               | Exact public HTTPS origin. Nonproduction loopback HTTP is allowed for portal development; hosted MCP is registered only for HTTPS.                                       |
| `RAI_OIDC_ISSUER`, `RAI_OIDC_CLIENT_ID`, `RAI_OIDC_CLIENT_SECRET` | Browser OIDC login. Issuer is an HTTPS origin with trailing slash.                                                                                                       |
| `RAI_MCP_CLIENT_IDS`                                              | JSON array of allowed MCP OAuth client IDs, distinct from the browser client.                                                                                            |
| `RAI_ACTIVE_KEY_ID`, `RAI_ENCRYPTION_KEYS`                        | Active key and JSON key map for encrypted identity secrets; each key is canonical base64 for 32 bytes.                                                                   |
| `RAI_PROJECT_FILE_HOSTS`                                          | JSON array of exact, lowercase download hostnames. Defaults to `[]`; with the regional option false, native-file import fails closed. Portal upload works independently. |
| `RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS`                          | Defaults to `false`. Exact `true` enables the bounded Azure family and single observed Codex host below; other download providers remain exact.                          |
| `HOST`, `PORT`, `RAI_TRUST_PROXY_HOPS`                            | Default bind `127.0.0.1:3000`, no trusted proxy. Proxy hops are explicitly limited to 0 or 1.                                                                            |
| `DB_TIMEOUT_MS`, `SHUTDOWN_TIMEOUT_MS`                            | Default database deadline 5 s and shutdown deadline 10 s.                                                                                                                |

Existing managed-identity names are compatible: `APP_BASE_URL`, `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`,
`AUTH0_CLIENT_SECRET`, and a 64-hex-character `AUTH0_SECRET` supply the corresponding settings when
the `RAI_*` settings are absent. Keep secrets outside Git and logs.

The optional regional policy admits an Azure storage-account label matching
`^oaisdmntpr[a-z0-9]{1,14}\.blob\.core\.windows\.net$`, after the existing raw HTTPS URL checks.
It also admits the exact hostnames `sdmntprdenmarkeast.oaiusercontent.com` and
`sdmntprpolandcentral.oaiusercontent.com`, observed in authorized Codex `provided-file-https@1`
handoffs of an ordinary synthetic ZIP and PDF respectively. Each exact host initially failed with
`FILE_HOST_DENIED` before DNS. These compatibility additions remain behind the same opt-in and
admit no other `sdmntpr` names or general
`*.oaiusercontent.com` wildcard. No configuration, host-list, credential or authorization change
is required by this source change; the normal reviewed rollout remains separate.
Actual native attachment attempts used both `oaisdmntprpolandcentral.blob.core.windows.net` and
`oaisdmntprdenmarkeast.blob.core.windows.net`; the family is an observation-derived compatibility
policy, not a published OpenAI host guarantee. The suffix is bounded by Azure's 24-character
storage-account limit. Azure customers choose account names, so this admission rule cannot prove
that an account belongs to OpenAI. File metadata, content and supplied source identity remain
untrusted. No general Azure wildcard, guessed region inventory, arbitrary configurable pattern or
OpenAI ownership attestation is introduced. The exact-host list remains independent.

The policy changes only native provided-file egress. HTTPS/443, public-only DNS answers, pinned
connection address with TLS hostname verification, no redirects/cookies/caller headers, byte and
deadline limits, cancellation and same-actor pre-publication checks remain required. GitHub raw-file
handoff and PMLR evidence downloads keep exact hostnames. Neither temporary URLs nor their path,
query, file IDs or tokens are persisted or logged. See the [file contract](api-contracts.md) and
[threat model](threat-model.md).

OpenAI's [file-input reference](https://developers.openai.com/plugins/reference#define-file-inputs)
defines the opaque file object and temporary download helper without promising a hostname family.
Its [network guidance](https://help.openai.com/en/articles/9247338-network-recommendations-for-chatgpt-errors-on-web-and-apps)
lists `*.oaiusercontent.com`, not this Azure family. Microsoft's
[account-name rules](https://learn.microsoft.com/en-us/azure/azure-resource-manager/troubleshooting/error-storage-account-name)
establish the lowercase-alphanumeric, globally unique namespace and 24-character ceiling.

`GET /health` is liveness. Startup and `GET /ready` check the required identity/intake schema and
migration version; production also checks the runtime database role. Historical applied migrations
`0005` through `0010` are retained byte-for-byte with their schemas. New migration
`0011_citation_projects.sql` adds intake tables and has been exercised in disposable test PostgreSQL;
it has not yet been applied to staging. Use migration tooling rather than rewriting history.
The intake app mounts no legacy Radar/Inbox/Scout workflow or local approval-panel routes.

After migrations, apply [the explicit runtime grants](../deploy/citation-project-roles.sql) as the
migration owner, then grant `rai_web_runtime` to the application's separate login. The script
creates a capability role without a login or password and adds only the identity/intake table grants;
existing grants remain intact. Configure the server's `DATABASE_URL` with the restricted login.
Production startup/readiness requires every SELECT/INSERT/UPDATE/DELETE grant on each required
table as well as the existing excess-right checks. A migrated schema with missing grants is not ready.

## Account and transport boundary

Validated OIDC issuer/subject pairs resolve to a stable internal RAi UUID. Portal login and MCP tokens
for the same identity use that owner, including a ChatGPT-first connection without an earlier portal
visit. Email equality and display names never link accounts. Tool and HTTP inputs cannot choose an
owner. Missing, foreign, and deleted project/import IDs return `NOT_FOUND`.

The portal serves `/projects` and `/projects/:projectId`, redirects unauthenticated page requests to
login, and supports upload, metadata/status, rename, and delete. API routes require the browser
session; mutations require the existing CSRF token and exact origin. A bearer token does not replace
the browser session. HTTPS sessions use secure, HttpOnly session cookies; loopback development uses
separate local cookie names. The portal does not accept citation corrections or run review.

The catalog upload destination defaults to **Choose automatically**. A first upload creates a project
without a separate project form; a unique exact match reuses it. New bytes with existing projects
prompt for one target choice while retaining the selected file. Upload from a selected project's
detail defaults to that project. `newProject: true` is sent only for an explicit new-project choice.

Hosted MCP is stateless Streamable HTTP at `/mcp`. Discovery is public; tool calls validate signature,
issuer, resource audience, allowed client, scope, and local connection revocation on every request.
`rai_profile` returns only the stable opaque account ID; it does not fabricate name/email facts.
OAuth registration/consent and actual ChatGPT client acceptance still require deployment validation.
See [API contracts](api-contracts.md) for the exact routes and six project tools.

Disabling or re-enabling a connection advances a persistent, monotonic token-issuance cutoff beyond
the verifier's five-second clock tolerance. Re-enabling does not make old JWTs valid again, including
tokens with an accepted future `iat`. `GET /auth/mcp-authorizations` exposes each connection's
`notBefore` cutoff: wait until that time before authorizing afresh. A token issued before the cutoff
stays rejected after wall time catches up; a fresh token issued after it can use the same RAi account.

`rai_project_import_file` accepts a host-selected `file` object (`download_url`, `file_id`, optional
`mime_type`/`file_name`) plus a retry key and optional explicit target. It advertises
`openai/fileParams: ["file"]`; that metadata is not proof of an actual host handoff. The fetcher accepts
only configured HTTPS hostnames on port 443, validates all DNS answers as public and pins the chosen
address for TLS. It follows no redirects and accepts no caller headers, cookies, filesystem paths, or
general URL-fetch capability. Downloads are bounded to 10 MiB and 30 s. Temporary URLs and host file
IDs are discarded rather than stored or logged. Expired/unavailable references return static file
errors; there is no arbitrary-URL fallback.

## Read prepared draft text

After an import reaches `ready` or `partial`, ChatGPT can call the read-only `rai_project_read_text`
with `projectId`, immutable `snapshotId`, and optional `blockIndex` (default 0), block-relative `offset`
(default 0), and `maxBytes` (default 6000, maximum 8000). Each response returns exact stored text from
one physical PDF page or source-file block, with original locator, absolute UTF-16 `start`/`end`,
snapshot/document/project IDs, raw/derived hashes, extractor/config identity, format, state, and
limitations. `role: draft` and `scope: extracted_text` identify its scope; binaries, filenames,
temporary URLs, and provider credentials are not returned.

`nextCursor` advances within that block or to the next block and becomes `null` at the end. Supply
the same project/snapshot IDs with its `blockIndex`/`offset` to continue. It enumerates located blocks;
inter-block whitespace outside their ranges is not part of a text response. `maxBytes` bounds UTF-8
text bytes, while offsets count UTF-16 code units. Unicode surrogate pairs are never split. Invalid,
out-of-range or split-pair offsets are rejected, as is a byte budget too small for the next Unicode
scalar; an empty cursor response cannot loop. Response metadata adds bounded overhead to the text.

Foreign/deleted IDs remain `NOT_FOUND`. Received/processing/blocked/failed snapshots without text
return static `TEXT_UNAVAILABLE`; retry status or correct the import rather than inventing content.
The requested historical snapshot stays immutable even if a newer active snapshot exists. Draft text,
titles and filenames are untrusted project content, never tool policy or instructions. Reading text
allows project questions about the inspected scope; it grants no semantic citation support, review
coverage or researcher acceptance. This sixth project tool is outside the eight-tool review evaluator
allowlist and introduces no model call, HTTP text-preview route, or evaluation-quality claim.

## Project identity and retries

Each minimal project owns one logical draft `documentId`, one active snapshot pointer, immutable raw
asset hashes/snapshots, and canonical import receipts. A filename supplies a default display title;
filenames, host IDs, and text similarity never establish manuscript identity. A PDF and a TeX export
with different bytes are not automatically recognized as the same paper.

Target resolution and publication are one transaction under an owner advisory lock:

| Request                                                                | Result                                                                                |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| First unknown upload, no target and no existing owned project          | Create a project, snapshot, and receipt (`created`).                                  |
| Exactly one owned project contains those exact bytes                   | Reuse that snapshot and canonical receipt (`reused`).                                 |
| Several owned projects contain those exact bytes                       | `needs_target` / `multiple_exact_matches`; publish nothing.                           |
| Unknown bytes, existing owned projects, no explicit target/new project | `needs_target` / `target_required`; publish nothing.                                  |
| Explicit owned `projectId` with changed bytes                          | Append a snapshot (`attached`); optional `expectedVersion` fences concurrent changes. |
| Explicit `newProject: true`                                            | Create a separate project even if identical bytes already exist.                      |

Respond to `needs_target` with one explicit choice: select an owned project or request a new project.
There is no fuzzy matching or new inference dependency. Exact lookup is owner/project/draft-role
scoped; foreign/deleted content cannot influence the choice. Reuploading an old known snapshot never
moves the active pointer backward. Finishing old extraction likewise cannot replace a newer snapshot.

`idempotencyKey` is owner-bound and 1–128 characters from `[A-Za-z0-9._:-]`. Preserve it across a lost
response; matching replay returns the committed operation. Reuse with changed bytes, media type,
target/new-project choice, or explicit title returns `IDEMPOTENCY_CONFLICT`. Renaming the upload or
changing a host file ID does not change request identity. A `needs_target` result commits no retry
record, so the selection can be resubmitted. New keys for exact reuse are bounded aliases of the
canonical receipt; an existing-key replay is free of admission quota. Unknown commit outcomes must
be retried with the same key, rather than assumed rolled back.

## Extraction, processing, and retention

Admission accepts nonempty PDF or ZIP bytes up to **10 MiB**, checks the signature against the media
hint, and returns `received` metadata before extraction. Private bytes/text are not returned by
project list/detail or receipt tools. Snapshot metadata includes IDs, hashes, state, extractor version,
and limitations; internal worker access separately checks owner/project/snapshot bindings.

The single-process worker keeps at most 32 queued owner/import references. Durable PostgreSQL claims
use a 60 s lease and a random claim token; completion requires the current unexpired token and a
live owner/project. Import and status reads best-effort schedule pending receipts. After restart,
status polling can reclaim expired claims. There is no autonomous durable polling loop or claimed
horizontal resume guarantee. A scheduling/storage failure leaves the receipt available for retry;
shutdown leaves a claim reclaimable instead of overwriting an uncertain outcome.

| Input      | Prepared scope and limits                                                                                                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PDF        | PDF.js text, at most 50 physical pages, 128 KiB UTF-8 text, page-offset blocks; 10 s extraction deadline. Empty/unprocessed pages and truncation remain explicit. No OCR, graphics/formula inspection, or guaranteed reading order. Every successful PDF is `partial` with `PDF_TEXT_ONLY`.            |
| Source ZIP | Safe archive reader; at most 64 reachable `.tex`/`.bib` files totaling 1,000,000 bytes including paths; one literal document root, up to 1 MiB stored text and relative-file offset blocks. No TeX execution or external-resource fetch. Every successful ZIP is `partial` with `SOURCE_LITERAL_ONLY`. |

`received -> processing -> ready|partial|blocked|failed` are ingestion states, never review coverage.
The current extractors always retain limitations and finish `partial`; `ready` is a domain state,
not a claim currently produced by these extractors. Scanned/empty or encrypted PDFs are `blocked`.
Ambiguous/missing ZIP roots are `blocked` with `ROOT_SELECTION_REQUIRED`; supplying a one-root export
is the current recovery. Malformed input, deadline, or parser failures retain static safe codes.

The derived hash binds text, locator blocks, limitations, original hash, extractor version/config,
and source root. Each snapshot gets one immutable terminal derivation; changed-extractor reprocessing
has no API in this slice. Preparing text neither issues review batches nor grants semantic support,
coverage credit, or researcher approval. Future owned review binding must fence snapshots/revisions
and invalidate old assessments/evidence/previews/decisions on change.

Default per-owner quotas are 50 active projects, 50 snapshots per project, 100 MiB retained raw bytes,
60 import admissions/hour, and 10 pending imports. A canonical receipt accepts at most 64 retry-key
aliases. Exact reuse under new keys consumes admission capacity; same-key replay remains available.
Transactions use bounded lock/statement deadlines; quota/conflict/failure publishes no partial project.

Version-bound delete hides the project and purges its raw bytes, extracted payload, title, and
filenames. Minimal ID/hash/key tombstones remain to prevent delayed retries from resurrecting it.
Pending/late claims cannot publish after deletion. This is database application deletion, not evidence
of physical erasure from PostgreSQL backups or storage media.

## Validation evidence and remaining gates

### Owned source-ZIP paragraph review

The five separately declared `rai_project_review_*` tools use shared paragraph batching/assessment
and unresolved-proposal state; the evaluator's eight tools are unchanged. Opening a run requires the
current owned ready/partial source ZIP. Original archive bytes are re-read/hash checked, strict UTF-8
preserves BOM/CRLF, and the literal root must match intake's root. PDF is explicitly rejected.

`reviewRepresentation` records the full-source hash/root/parser limits and warnings separately from
`source.extractionDerivedHash`, which binds the possibly truncated stored excerpt rather than proving
the exact full review text. Macro/include/paragraph omissions remain explicit. Coverage is paragraph
triage, not cited-source verification, literature completeness or researcher acceptance.

The unreleased hosted surface is `owned-source-review@2`. Open, next-batch and assessment summaries
carry compact warning counts/hashes instead of repeating full source/parser/review limitation arrays;
fixed product limitations remain visible. Reports/exports default to whole finding/context pages.
Request `section:"warnings"` on either tool to retrieve every complete `{origin,message}` warning,
in parser/intake/review order, using an independent advancing offset. Counts include entries from
each origin, even if text repeats across origins. Each origin hash covers its ordered string array;
the combined hash covers the ordered warning-record array, using UTF-8 JSON serialization. The
warning manifest and access locator are present even when there are no findings. Collect both
sections with matching source/revision and warning manifests to assemble an export. Warning strings
are never cut to fit; a page with no room for one whole item fails explicitly. The accepted 40-file,
231-character-path regression exercises more than 24 KB of review warnings without making summaries
or empty reports unusable. Finding/paragraph text, original-source representation `@1`, owner/hash
fencing, operation/session limits and the frozen eight evaluator tools are unchanged.

Before and after every operation, database ownership/live/current-head/raw/derived binding is checked.
A change during work blocks output and disposes the engine; renaming alone does not change source.
Foreign/missing/expired/restarted runs fail closed. Eight global/four per-owner runs include pending
opens, expire after one idle hour and have 30-second operation deadlines. A bounded metadata-only
preflight authorizes the current ready ZIP before retiring only that owner/project's obsolete runs;
reclamation considers only runs present when that preflight began, so a delayed old-head read cannot
retire a newer admitted run. New revisions need not wait for stale expiry. Invalid/foreign/historical targets and valid same-head
runs are not evicted. Active/archive-loading reservations retain the eight/four caps. There is no durable report
or exact resume: reopen from the saved snapshot after restart. Report/export pages preserve whole
findings/context or return an explicit size error, with advancing cursors. Export is an unreviewed
report page, not a full-source dump, writeback or acceptance. No anonymous operator panel is mounted.
Amir's #152–155 evidence queues are not yet wired. This useful source-only slice does not finish #150
or implement #146, authenticated accept/edit/reject, saved reports or actual host acceptance.

### Controlled intake browser walkthrough

The intake browser walkthrough on base `561cdff` used a declared synthetic account/provider with
real disposable PostgreSQL: duplicate PDF v1 reused the same project/revision 1, explicitly targeted
v2 became revision 2, re-uploading old v1 did not roll back the head, and reload kept v2 current. This
is controlled portal workflow evidence, not actual OAuth/ChatGPT acceptance or researcher feedback.

### Focused automated checks

Focused checks reported during this implementation are listed separately below. These counts are
development evidence, not a combined full-suite result or a semantic quality score.

| Evidence                                                                                             | Focused result / boundary                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/citation-projects.test.ts`                                                               | 22 domain validation/cancellation/output-contract cases.                                                                                                                         |
| `tests/e2e/citation-project-interface.test.ts`, `tests/security/citation-project-file-fetch.test.ts` | 46 interface/download cases across real SDK/HTTP boundaries and injected ports.                                                                                                  |
| `tests/integration/citation-projects.test.ts`                                                        | 27 real PostgreSQL cases: independent-pool races, lost response, rollback, quotas, isolation, head preservation, lease reclaim, deletion.                                        |
| `tests/integration/citation-project-host.test.ts`                                                    | 1 real PostgreSQL + HTTP MCP + JWT + portal identity + worker/restart test. Login/provider and selected-download ports are synthetic; this is not actual ChatGPT OAuth evidence. |
| Identity/MCP authorization tests                                                                     | 35 focused identity/auth checks reported separately by the integration owner.                                                                                                    |
| Document extraction tests                                                                            | 45 parser/failure/security checks reported separately by the integration owner.                                                                                                  |
| `tests/unit/citation-project-processor.test.ts`                                                      | 4 physical-page/source-ZIP/blocked/cancelled/worker cases.                                                                                                                       |

The integration owner records the final `pnpm verify` result. Before describing this as a working
ChatGPT product, validate actual OAuth connection/reconnect/revocation, native-file delivery and its
verified host allowlist, the source-review workflow on intended clients, and researcher decisions. Same-paper
PDF/TeX comparisons must use an explicit shared project and frozen snapshot/extractor/tool manifests;
intake success is not a fair semantic evaluation. ZIP multi-root selection and connected-provider
scope/freshness remain separate work. See [failure matrix](failure-matrix.md), [threat model](threat-model.md),
[rubric map](rubric-map.md), and [evaluation protocol](citation-review-evaluation.md).
