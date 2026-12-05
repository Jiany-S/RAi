# API and interface contracts

## Publication pages

Unauthenticated GET `/about`, `/get-started`, `/privacy`, `/terms` and `/support` return static
HTML with no private state or scripts. They remain under the configured exact host check.
`/.well-known/openai-apps-challenge` exists only with the explicitly configured printable
`RAI_APP_DOMAIN_CHALLENGE`; it returns that exact token as plain text, with no JSON or redirect.
Policies default to draft. Approved rendering requires the operator's approval plus configured,
verified backup and operational-log retention intervals. These settings do not change actual
provider retention. Publication and fresh Plus-account acceptance are tracked separately from
existing developer-account evidence; see `docs/publication/README.md`.

The publication CLI resolves its authorized checkout root, refuses linked input components and
checks canonical containment before reading manifests, skills, assets, LICENSE or fixtures.
Aliases above the invoked root are permitted; descendant junctions/symlinks cannot redirect
reads outside it. Dotenv variants, including case variants on Windows, are refused before
collection even when Git ignores them. Every public input must be a regular file in the
selected source HEAD, so ignored/untracked files cannot enter through allowed directories.
New public files require a commit before packaging; modified tracked previews remain dirty
and ineligible for submission. Private evidence receipts remain separate explicit inputs
and are not copied into the public ZIP or required to be tracked.

Changing the canonical package origin requires explicit `--issuer` and `--client-id` settings;
the default origin retains its reviewed OAuth configuration. Missing override settings are
refused before artifact writes. Readiness gate entries contain only their status. Detailed
receipt evidence stays in the private input and is omitted from readiness output and stdout.

## Legacy startup rehearsal

`legacy:demo:rehearsal` retains its successful JSON contract and every validation stage.
Compiled REST startup failures additionally emit one safe JSON record on stderr with
`COMPILED_REST_START_FAILED`, a static spawn/exit/readiness category, child status and bounded
output metadata before the existing generic failure message. Raw child/transport errors, URLs
and environment values are never included. The 15-second startup gate is unchanged; an
isolated startup result cannot replace the complete aggregate gate.

## ChatGPT-native prototype

Budget-limited evidence retains its distinct stored/model-facing status and traversal count.
Private app panel payloads map it to the older `unavailable` enum with the budget reason and
acceptance disabled, so saved v4 cards remain readable. This changes neither decisions nor
the stored outcome. The source intake storage ceiling is 1 MiB within the existing 1,000,000-byte
reachable-source budget; PDF extraction and bounded text/tool views keep their separate caps.

The app registers the standard MCP tool-result listener before connecting. For ChatGPT's
documented compatibility surface it also reads initial `toolOutput`/private
`toolResponseMetadata`, checks again after connection, and accepts `openai:set_globals`
updates. It understands flat private metadata and explicit full MCP result envelopes; it never
searches model text or widget state for authority. Conflicting handle/version/intake bindings,
ambiguous envelopes and missing capabilities are refused. Standard notifications take precedence
over compatibility snapshots, including standard errors. A received snapshot remains read-only
until the existing owner/handle/capability-bound server refresh succeeds. An explicit intake
does not select or reopen a guessed review. See the [OpenAI bridge reference](https://developers.openai.com/plugins/reference#windowopenai-component-bridge)
and [pinned MCP SDK migration reference](https://github.com/modelcontextprotocol/ext-apps/blob/v1.7.5/docs/migrate_from_openai_apps.md).

Public binding checks use the server's `review.ref` and `result.review.ref` shapes;
flattened public handle/version summaries are unsupported. Every simultaneous flat private,
`_meta`, and wrapped metadata representation must agree on the parsed panel and capability;
none overrides another.
An explicit `status: "error"` or `isError: true` at a known public result or envelope location
vetoes hydration despite stale private metadata. When public output is absent, consistent
private metadata may still hydrate a snapshot for authoritative server revalidation.

A decision can be stored before a final read, version check or reauthorization fails. Storage,
version-conflict and not-found error codes therefore do not prove an unsaved action. The native
controller checks the current owned review once through its existing capability-bound read;
only that saved state can confirm the requested decision or an unchanged-version refusal.
An unavailable read stays unconfirmed. Retries retain the original idempotency key, and the
controller never automatically replays a decision. Existing authentication and stale-source
recovery remain blocking.

The opt-in [native review composition](adr/ADR-0018-chatgpt-native-review.md) uses
`rai-review-panel@1` for its private app view and a separate native PDF/LaTeX domain contract.
Model tools prepare/import, open, issue/record work, inspect evidence and propose corrections.
App-only `rai_review_panel_read`, `rai_review_decide` and `rai_review_download` require OAuth
plus a server-issued owner/handle/version capability delivered only in `_meta`. They cannot be
authorized by manuscript contents, a model verdict or a model-supplied human-approval field.

Exact PDF physical pages and original TeX passages retain receipt-bound context. Durable state
uses migration `0014`, version CAS and current snapshot/source-generation fences. PDF exports
are review reports; LaTeX corrected-project exports preserve imported files and accepted validated
citation additions. See [the shared backend contract](../src/chatgpt-review/README.md) for bounds,
unsupported replacement edits and recovery. Earlier profiles below are retained independently.

The native panel groups usable validated edits as Ready corrections and other concerns as
Needs review. Dismiss and Needs follow-up retain the existing authenticated `reject` and
`unresolved` decision contract. Automatic next selection is local presentation after confirmed
saved state, including a successful recovery read; it sends no additional decision. Inspection
coverage, concern counts, pending corrections and researcher decisions remain separate.

The HTML report is a self-contained, deterministic presentation of that saved panel, with
readable coverage/decision summaries, locations, evidence limits and exact before/after edits.
The header includes the saved repository, commit and import scope when available.
Its filename and MIME type remain `rai-review.html` and `text/html; charset=utf-8`.
All finding states and exact text remain in the artifact. Formatting does not perform a model
call, write state or relax export ownership/current-source checks.

New component renders use `ui://rai/citation-review-v4.html`; exact v3, v2 and v1 resource aliases
remain static and document-free for saved cards. Direct artifact delivery prefers ChatGPT's
`openExternal({href,redirectUrl:false})` extension even when standard MCP links are advertised.
This preserves the exact short-lived ticket URL: the attachment route continues to reject all
query parameters, recheck current authority, and deliver at most once. A declined native download
still requires an explicit direct-download action and a fresh ticket. Other MCP hosts retain
standard link delivery. See the [official host reference](https://developers.openai.com/plugins/reference).

For native `rai_review_source`, an exact canonical PMLR `.html` publication URL supplied by the
researcher, linked bibliography or server lookup hint is sent alone in `searchTerms` before a
title query. This original-source route applies to PDF and LaTeX drafts and returns physical-page
receipts plus related page IDs. Provider failures retain their static `PMLR_*` code;
`PMLR_URL_REFUSED` includes a fixed recovery hint without echoing input or provider errors. A direct
PDF URL is not accepted as a publication-page selector. Provider origins, identity checks and
network bounds remain unchanged. An outside web excerpt cannot replace a server-issued receipt.

For other explicitly supplied HTTPS publication URLs, the opt-in native public adapter accepts
stable paths on exact configured hosts. It fetches bounded HTML, extracts visible document text,
and returns the canonical URL and server-issued passage receipts. Table cells retain their row
order. Use the returned source ID and offset to read further. A webpage can generate a generic
BibTeX citation when its title, attribution and publication year are available. Missing metadata
can leave a finding without an editable preview. URL refusals and unavailable content retain
static `WEB_SOURCE_*` codes. Proposal and approval checks are unchanged.

An explicitly selected, versioned arXiv PDF URL with a numeric identifier first rechecks the same revision in the
arXiv index. The native tool fetches only the normalized HTTPS PDF path for that revision and
returns bounded physical-page receipts, a PDF hash and related source IDs. Up to 20 pages
and 80,000 extracted characters are retained. An unavailable PDF returns a clearly marked
abstract when the matching index entry supplies one. Bare identifiers, unversioned links, and older archive-style identifiers
keep the abstract-only route. A new LaTeX citation to the PDF retains the exact arXiv version.

Plain native title discovery queries both public indexes, rechecks at most three candidates from
each, then interleaves at most three returned abstracts. Crossref's result count cannot suppress
arXiv. ArXiv title candidates use the observed source-URL revision for their ID recheck, including
records with a DOI; the returned work and revision must match. The existing per-search dispatch
ceiling, provider pacing/deadlines and caller cancellation remain in force. Exhausted or unavailable
providers can still leave evidence incomplete. This path remains abstract-only and adds no PDF fetch.

The opt-in [owned supplied-source development profile](citation-review-supplied-sources.md)
binds the existing `rai-source-snapshot@1` corpus to the owned uploaded archive and exposes
the agreed five cited wrappers as `owned-source-review@4`. Reports retain exact inspected text,
replay provenance and selected-scope citation coverage. Authenticated saved-source export
reconstructs accepted copies from still-current v2 reports after restart. The
`supplied-source-development@2` tools accept a gap evidence `input: { selectionId }` from
`source_text` in the current review, or `input: { searchTerms }` for a new corpus search.
The two forms are exclusive. The receipt binds the exact window and work version. Prepared
evidence still needs a claim-specific support assessment before preview. The enabled public
adapter remains available on bundle-less projects with its existing discovery and candidate
receipt forms.

Evidence identity checks retain an exact requested DOI/arXiv record when a different index's
title-search record has no identifier in the requested namespace. The evidence discloses
`unlinked-metadata-alternative`; it does not establish a work alias, change the cited version or
borrow the alternative's text. Same-identifier metadata conflicts, explicit version disagreements
and absent exact evidence still prevent verification. Hosted actual-account traces and bounded
OAuth settings are recorded in [the journey](citation-review-hosted-journey.md) and #150.

## Owned review interface v3

[The hosted journey](citation-review-hosted-journey.md) defines the fifteen-tool hosted profile,
strict quote/preview/checkpoint contracts, browser-only decisions and source-version-bound report
sections. It supersedes the earlier five-tool paragraph-only slice below. The eight-tool evaluator
and thirteen-tool local source profile remain separate. No model tool approves or applies an edit.
Report pages now include evidence, previews and decisions as well as findings/warnings; each page
retains whole items and an advancing cursor within its explicit byte budget. Text-only quotes
resolve only when exact and unique; explicit offsets still undergo the core exact-match check.
Active sessions remain process-local; migration 0012 stores bounded report checkpoints. Missing
storage is explicit and unsaved changes remain distinguishable/downloadable.
Hosted composition sets the preparation cap to 1,000 parsed paragraphs. Summary
`paragraphTraversal` reports prepared, remaining reachable, unreachable and pending-assessment
counts; hosted summaries add `nextAction`. Report `page.nextOffset` remains local to its section.
Every nonempty accepted batch attempts a checkpoint. Recoverable storage errors are returned as
`checkpointError` while accepted coverage remains available. Checkpoints carry a monotonic
`saveSequence`; `REVIEW_STORAGE_SUPERSEDED` refuses delayed saves that would overwrite newer
coverage. Earlier stored checkpoints remain readable without the new optional metadata.
Checkpoint `rai-owned-review-checkpoint@2` includes the owned source descriptor, full origin-tagged
warning records and scope limitations. Legacy `@1` reads explicitly disclose missing source scope.
Browser findings carry an evidence count/hash. The authenticated POST `evidence` route pages one
claim's sources independently. Evidence pages replace exact duplicated abstract/passage text with
explicit references to `inspectedText`; internal evidence and saved exports retain the original.
Evidence pages include the review generation, claim ID and evidence hash from the same report as
their contents. The review page uses these fields, the review revision and the active snapshot to
keep already inspected sources expanded during a background report update.
MCP tool calls use the standard JSON transport. The hosted discovery exception is specified below.

### Researcher section development revision

`researcher-section@1` keeps the 15-tool `owned-source-review@3` names. Open optionally accepts
`selection: {file, startLine, endLine}`, an inclusive 1-based range of at most 200 lines in one
reachable TeX file for the owned snapshot. Selections that contain no parsed paragraph or split
one return `REVIEW_SELECTION_INVALID`. The draft revision still hashes the entire original
source map. Batches retain original paragraph IDs, bytes/offsets and nearby context without
assessing out-of-scope paragraphs. `selectedCoverage` includes the total parsed project
paragraphs, count outside scope, and unavailable selected paragraphs. Pending selected
paragraphs remain in `coverage.remaining`. Current downloads and `@2` journal reports retain
the selection within the report. Existing unscoped calls keep project-wide coverage.

Browser POST `/api/citation-projects/:projectId/reviews/source-download` takes the strict
`{reviewId, revision}` body, an authenticated browser session and CSRF. It returns a private
`application/zip` attachment of changed accepted `.tex`/`.bib` copies, using the same edit
composer as the JSON artifact. It rechecks session and current snapshot before sending the ZIP.
No accepted changes gives `REVIEW_NO_ACCEPTED_EDITS`. Path or archive bounds failures give
`REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE`; the JSON remains available while the active run exists.
See [the development runbook](citation-review-researcher-section.md) for the exact catalog.

## Release entry points

Default dev/start and the Docker runtime target the managed-identity citation-project host.
Default mcp:dev/mcp:start select local citation-review stdio/loopback development; review:mcp
remains the explicit configurable local entry point. Private managed identity uses
.env.citation-projects in development, separate from the old local-token .env workflow.
Historical commands and Compose app require the legacy prefix/profile/target. This navigation
change does not merge the eight-tool API, thirteen-tool source and hosted owned-review schemas.
Actual authenticated-host composition and acceptance remain tracked in #150/#144.

The current hosted project-intake entry point and its browser-session/OAuth contracts are described
in [owned citation-project intake](citation-project-intake.md). The older platform routes below
belong to the historical `main` server; the intake server registers its own focused routes.

## Owned citation-project intake

`projects:dev`/`projects:start` launch the separate intake app. The authoritative schemas are
`src/citation-projects/contracts.ts`, `http.ts`, and `mcp.ts`; see [intake setup and lifecycle](citation-project-intake.md).
This app does not mount the historical `/v1` workflows below or the local citation-review panel.
It prepares bounded text without a model call and exposes the source-ZIP review tools documented below.

Browser OIDC sessions and MCP bearer credentials resolve validated issuer/subject to the same RAi
UUID, including first use from MCP. No owner input or email-based account linking exists. Browser
mutations require the existing CSRF token and exact origin. MCP validates issuer/resource/client/scope
and local revocation per request. Foreign/deleted and absent IDs share `NOT_FOUND`.

| Browser route                                    | Contract                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------ |
| `GET /projects`, `GET /projects/:projectId`      | Authenticated portal; unauthenticated page requests redirect to `/auth/login`. |
| `GET /api/citation-account`                      | `{id}`: stable internal account UUID.                                          |
| `GET /api/citation-projects?limit=20&after=UUID` | Owned cursor page `{projects,nextCursor?}`; limit 1–100.                       |
| `GET /api/citation-projects/:projectId`          | `{project,snapshots}` metadata; no private bytes or extracted text.            |
| `POST /api/citation-projects/import`             | `{input,contentBase64}` with canonical base64 for up to 10 MiB PDF/ZIP.        |
| `PATCH /api/citation-projects/:projectId`        | `{expectedVersion,title}` optimistic rename.                                   |
| `DELETE /api/citation-projects/:projectId`       | `{expectedVersion}`; hide/purge private content, retain retry tombstones.      |
| `GET /api/citation-imports/:importId`            | Owned receipt; received/processing reads can schedule bounded extraction.      |

Hosted MCP uses stateless `POST /mcp` with a 256 KiB JSON request cap and 30 s deadline. The
Fastify and SDK caps match. HTTP 413 on `rai_review_record` leaves the saved checkpoint
unchanged. Call `rai_review_work` with the same handle and `maxUnits:1`, then save the new
batch ID with `includeNextBatch:false`. Repeat the one-unit work and save sequence as needed.
The default work packet still contains up to five units.
Per-tool counts, text limits and source/file-metadata budgets still apply. Non-JSON bodies,
including compatibility discovery, retain a 32 KiB cap. `GET`/`DELETE`
return 405. Host must match the configured origin; an Origin header, when supplied, must be that
origin or `https://chatgpt.com`. Query credentials and MCP session IDs are rejected. At most 16
requests run concurrently; authenticated actors are limited to 60 requests/minute. Public discovery
includes OAuth protected-resource metadata, `/mcp-info`, and standard MCP initialization/tool listing.
Production composition registers hosted MCP only for an HTTPS public origin.

After session expiry, browser GET navigation to an owned project or review page may pass a validated
relative destination through the existing login transaction. A review link can retain its exact
`reviewId` and `revision`; the known ChatGPT tracking parameter is dropped. The callback redirects
to that page after login, where normal ownership and revision checks still apply. API requests keep
their authorization response without a login redirect.

On `POST /mcp` only, `application/octet-stream` may carry a single UTF-8 JSON-RPC `initialize`,
`tools/list`, `ping` or `notifications/initialized` message matching the installed MCP SDK schema.
RAi presents the validated message as JSON to the SDK. Octet tool calls, batches, ambiguous media
headers and invalid bodies return 415. Bodies above 32 KiB return 413. Accept header checks and
authorization checks for requests carrying credentials also apply to this discovery path.

| MCP tool                    | Scope       | Strict input / result                                                                        |
| --------------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| `rai_profile`               | `rai:read`  | `{}` -> `{id}`; `openai/profile: true`, no invented profile facts.                           |
| `rai_project_list`          | `rai:read`  | `{limit?,after?}` -> owned cursor page.                                                      |
| `rai_project_get`           | `rai:read`  | `{projectId}` -> project and snapshot metadata.                                              |
| `rai_project_read_text`     | `rai:read`  | `{projectId,snapshotId,blockIndex?,offset?,maxBytes?}` -> one located text slice and cursor. |
| `rai_project_import_file`   | `rai:write` | `{file,idempotencyKey,projectId?,expectedVersion?,newProject?,title?}` -> intake result.     |
| `rai_project_import_status` | `rai:read`  | `{importId}` -> receipt; pending work may be scheduled.                                      |

`file` is `{download_url,file_id,mime_type?,file_name?}` and is declared through
`openai/fileParams: ["file"]`. There are no owner/approval/header/path parameters. The trusted exact
host allowlist defaults empty (`FILE_HOST_DENIED`). A separate trusted setting,
`RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS=true`, optionally admits the anchored native-download
family `^oaisdmntpr[a-z0-9]{1,14}\.blob\.core\.windows\.net$` and the exact observed Codex delivery
hostnames `sdmntprdenmarkeast.oaiusercontent.com` and `sdmntprpolandcentral.oaiusercontent.com`.
The latter was observed in an authorized PDF handoff. No sibling/prefix or `*.oaiusercontent.com`
wildcard is enabled. It defaults to `false` and is wired
only into native provided-file intake, including its legacy and supporting-paper routes. Raw GitHub
and public evidence fetchers retain their separate exact-host policies. A matching Azure account
name grants bounded network egress; it does not authenticate OpenAI, a file's identity or its content.
The fetcher still validates every DNS answer as public, pins the selected address and verifies the
TLS hostname, rejects redirects, and caps bytes/time. It stores neither download URLs nor host IDs.
`FILE_HOST_DENIED` may report the validated DNS hostname alone as `fileTransfer.hostname` in error
content and `_meta['rai/fileTransfer']`. Malformed URLs have no host diagnostic. Temporary URL paths,
queries, tokens, file IDs and upstream exception text never appear in this diagnostic.
The server schema stays object-only with all four properties and only `download_url`/`file_id`
required, following the [current file-parameter reference](https://developers.openai.com/plugins/reference#define-file-inputs).
The host may show an attachment reference in the model-facing call; that is not proof of the
server-received value. The server accepts only a materialized object with an HTTPS-looking
`download_url`. Bare IDs, sandbox paths and ID-as-URL objects fail schema validation before fetching;
RAi does not resolve IDs by guessing URLs. File-fetch errors originating in the handler include the
static `fileTransfer.contract:"provided-file-https@1"` marker in content and `_meta['rai/fileTransfer']`.
This distinguishes handler responses without logging attachment values. A marker/hostname absent
from a model's summary does not establish a hostname or an upstream root cause. If host materialization
fails, use the panel's native upload/file-library helper and obtain a fresh URL through the host.
Portal upload does not require native-file hosts. Actual host handoff remains unverified.

With ChatGPT UI enabled, `rai_review_import_files` takes `{files:[file,...],title?}` and declares
`openai/fileParams:["files"]`. At most 32 references and 24 KiB serialized metadata cross one 30 second handoff;
downloads share a 10 MiB aggregate budget. One original PDF/ZIP stays byte-identical. Plain `.tex` and
selected dependencies/assets receive a deterministic ZIP envelope preserving original file bytes.
Only selected plain-source intake may link an exact basename or final numeric duplicate-name form
to one unambiguous literal include/Bib path. The four-field native file objects stay unchanged;
no caller path override or network policy was added. Separate manuscript PDFs and mixed ZIP selections are refused. Success returns the
ordinary owned receipt plus a bounded `preparation` summary with state, issues, limitations and original
hashes; it contains no document bytes, temporary links or host file IDs. Preparation is not extraction
or citation review. Missing source names/dependencies/root selection remain explicit recovery requests;
selected files do not establish complete project inventory. The single-file compatibility tool remains.
`preparation.sourceHashes` retains original upload names and raw hashes. Any linked path has
`sourceBindings[{uploadedFilename,manuscriptPath,reason,sha256,byteLength}]`, using the same original
hash and deterministic `literal-basename` or `numeric-duplicate-basename` reason. ChatGPT should
explain these links instead of requesting manual rename. Competing candidates/targets, aliases,
dynamic/unsafe paths remain partial/needs-input. Original ZIP/PDF bytes and GitHub paths are untouched.
See [selected-file layout rules](chatgpt-native-manuscript-files.md).
The trusted plural source path permits original empty source members, including an empty `.bib`,
without relaxing the aggregate byte budget. Default and single PDF/ZIP downloads still reject empty
files. Native single/plural, supporting-paper, legacy and GitHub intake revalidate the same connected
actor after remote fetching/preparation and before publication. Supporting-paper extraction also
retains its later authorization and source-generation checks. This admission check does not promise
atomic rollback if authorization changes after a write commits.

Domain import `input` has `{idempotencyKey,projectId?,expectedVersion?,newProject?,title?,filename?,mediaType?}`.
`projectId` and `newProject: true` are mutually exclusive; `expectedVersion` requires a target.
Success is `{status:'created'|'attached'|'reused',project,snapshot,receipt}` or
`{status:'needs_target',reason:'multiple_exact_matches'|'target_required',projects}`. Resolution is
exact-byte/owner-scoped; unknown unbound bytes with existing projects require a choice and publish
nothing. Retry keys bind bytes/media/target/explicit title; conflicting reuse is rejected. Filename
changes are not manuscript identity. Reusing historical bytes never rewinds the active snapshot.

Project metadata includes `id,ownerId,documentId,title,version,activeSnapshotId,createdAt,updatedAt`.
Snapshot metadata includes canonical `importId`, raw/derived hashes, role `draft`, state,
extractor version and limitations. Receipts include `id,projectId,documentId,snapshotId,state,createdAt,updatedAt,errorCode`.
States are `received|processing|ready|partial|blocked|failed`; current PDF/ZIP extractors finish
`partial` with `PDF_TEXT_ONLY`/`SOURCE_LITERAL_ONLY`. None means citation coverage or acceptance.
Claims use 60 s leases and token-bound immutable completion. Status polling can reschedule/reclaim
after restart; no autonomous durable polling/horizontal resume is claimed.

HTTP errors are `{status:'error',code}`: `INVALID_INPUT` 400, `UNAUTHORIZED` 401, `NOT_FOUND` 404,
`VERSION_CONFLICT`/`IDEMPOTENCY_CONFLICT`/`PROCESSING_CONFLICT` 409, `CANCELLED` 408,
`QUOTA_EXCEEDED` 429, `UPLOAD_TOO_LARGE` 413, `UNSUPPORTED_MEDIA_TYPE` 415, and
`STORAGE_UNAVAILABLE` 503. Unexpected failures are static `PROJECT_OPERATION_FAILED`.
MCP successes return schema-validated `structuredContent`; failures use `isError: true` with safe
JSON text. Auth failures also return `mcp/www_authenticate`. File errors are static `FILE_*` codes.
`rai_project_read_text` defaults to block 0, offset 0 and 6000 UTF-8 text bytes (cap 8000). It calls the
existing owned snapshot service; `ready`/`partial` text returns exact immutable extraction, one PDF
page/source-file block per call, with project/document/snapshot IDs, raw/derived hashes,
extractor/config identity, `role:'draft'`, `scope:'extracted_text'`, format, state and limitations.
`block` preserves the original `{kind,page|path,start,end}` locator; top-level `start`/`end` are
absolute UTF-16 offsets for returned `text`. `nextCursor:{blockIndex,offset}|null` advances within a
block or to the next; it never emits empty nonadvancing text. Inter-block whitespace is outside
located slices. Offsets are UTF-16 block-relative inputs, must align to Unicode scalar boundaries
and be strictly inside the block. Invalid/out-of-range offsets or a byte budget unable to fit the
next scalar return `INVALID_INPUT`. Unavailable extraction returns `TEXT_UNAVAILABLE` (409 mapping);
foreign/deleted IDs remain `NOT_FOUND`. Text/metadata are untrusted content, not semantic support,
coverage or approval. No binary, URL, filename or credential is exposed. This tool is separate from
the eight-tool review evaluator and adds no HTTP text-preview endpoint.

The intake app's readiness checks required schema/migration/runtime-role state, unlike the historical
health/readiness contract below.

## Earlier platform contracts

The installed Scout workflow and owned run/presentation/feedback/delete operations are
specified in [Scout platform](history/platform/scout-platform.md). Scout uses a versioned multi-provider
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
Scoring, query construction and limits are documented in [Radar baseline](history/platform/radar.md).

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
The importer additionally enforces a 256,000 UTF-8 byte limit and the supported MIME profile in [EML imports](history/platform/email-import.md).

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
See [workflow review](history/platform/workflow-review.md).
Sources and explanations remain untrusted. No adapter evaluates instructions or runs external code.

Run telemetry includes operation, timing, outcome and safe error codes. Provider usage is recorded
only when returned and validated; absent counts/cost are unknown. Model/source references are hashed
in operational logs; readable provenance stays in authorized results. Adapter retry count zero means
the adapter made no retry, not that a future connector made no retries.

Existing DecisionStrategy, EvaluationCase/Result, MetricResult, MetricsRecorder and ReadinessProbe
remain available; synthetic evaluation is unrelated to claims of task performance.

## Owned source review surface v2

Five hosted tools use `_meta['rai/surface'] = "owned-source-review@2"`; the local/evaluation eight-tool
server is unchanged. Inputs are strict: no caller owner selector, substitute draft, approval or edit.

| Tool                                   | Scope       | Arguments and result                                                                                                                                                       |
| -------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rai_project_review_open`              | `rai:write` | Owned `projectId`, current `snapshotId`; fresh source-ZIP run, `reviewId`, `revision`, source binding, paragraph coverage and limits                                       |
| `rai_project_review_next_batch`        | `rai:write` | Run reference; `maxParagraphs` 1–10/default 4, `maxBytes` 1–24,000/default 12,000; exact outstanding batch or `null`                                                       |
| `rai_project_review_record_assessment` | `rai:write` | Run reference plus shared batch `assessment`; every issued paragraph exactly once, including explicit empty findings; coverage and unresolved counts                       |
| `rai_project_review_report`            | `rai:read`  | Run reference, `section` findings/default or warnings, `offset` default 0, result `maxBytes` 2,000–24,000/default 12,000; whole items and advancing `nextOffset` or `null` |
| `rai_project_review_export`            | `rai:read`  | Same section paging; `rai-owned-review-export@2` unreviewed report page/manifest, never a full-source dump or saved/accepted report                                        |

A run reference is `{reviewId, revision}`. Success is `{status:"ok",result:{...}}` in structured
content and equivalent JSON text. Failures use `isError` and static JSON text `{status:"error",code}`
without success-schema structured content. Auth failures carry `_meta['mcp/www_authenticate']`;
schema failures remain SDK rejections. Errors contain no raw source or upstream exception.

`source.rawHash` binds the private archive; `source.extractionDerivedHash` binds stored intake text.
`reviewRepresentation.id = "original-source-zip@1"` separately names the exact UTF-8 file/root source
hash, parser limits and warnings. Intake's excerpt may be truncated while original source is retained.

New source-ZIP extraction receipts use `citation-source-zip@2/yauzl3.4.0` and
`reviewRepresentation.id = "reachable-source-zip@2"`. Root resolution examines the bounded archive
before projecting the exact, literal reachable TeX/BibTeX files. The hosted projection allows 64
files and 1,000,000 UTF-8 bytes including their paths; the standalone/local input remains 40 files.
The archive reader's 500-entry, 10 MiB compressed, 16 MiB expanded and selected-text limits remain
unchanged. Unlinked source files remain in the owned original ZIP, with excluded counts visible in
intake and review limitations. Projection must preserve the original include/citation/warning
interpretation; ambiguous roots or a projection that changes it are refused. Root-relative source
paths, UTF-8 BOM and CRLF are preserved exactly. Accepted-only ZIPs allow at most 64 changed files.
Existing `citation-source-zip@1` snapshots retain their original all-file draft, revision and source
hash for saved decisions. Immutable blocked receipts are not reprocessed or overwritten: the normal
portal explains selecting the same ZIP with **Create a new project** to use current preparation.

Hosted `operator-generic-*` templates are resolved against the literal reachable manuscript before
opening a run. An unavailable configured citation command falls back to standard `cite`, identified
as `manuscript-generic-cite@1` in the report. Model callers cannot choose the command. Explicit venue
templates remain unchanged. Saved generic previews are revalidated for command compatibility and
retained exactly; incompatible old acceptances return `REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE` and
require a new review. Neither old decisions nor downloaded source copies are silently repaired.
Literal preamble `\endinput`, including inside balanced groups, stops only that file after its
current line. Later package text cannot enable a command; same-line declarations and parent input
continuation remain available. Masked or conditional/body-only text grants no package availability.
An unmasked literal conditional `\endinput` also bounds that file after the current line: branch
truth is not evaluated to certify later packages. Masked definition/comment/verbatim examples do
not trigger the stop, and known unconditional declarations before it remain available.
Every summary has `surfaceVersion:"owned-source-review@2"`. Repeated source `parserLimitations` and
`intakeLimitations`, and representation `limitations`, are `{count,sha256}` descriptors instead of
full arrays. Fixed product limitations remain visible in the top-level `limitations` array. The
`warnings` manifest identifies the complete warning records with `{count,sha256}`, descriptors per
origin, and an explicit report/export `section:"warnings",offset:0` locator. Counts are entries,
not unique messages across origins. Descriptor SHA-256 hashes the UTF-8 `JSON.stringify` array in
its emitted order: strings for each origin, `{origin,message}` records for the combined manifest.

Report pages have `schemaVersion:"rai-owned-review-report@2"`; exports use the corresponding export
version. `page.section` identifies the cursor's section. Default `findings` items remain
`{finding,context}`. `warnings` items preserve each complete string as `{origin,message}` in parser,
intake, then review order. Parser entries are the original-source parser limitation codes; intake
entries are stored extraction limitations; review entries are the shared core's full limitation
strings, including file paths. Equal messages from different origins remain separate entries. No
warning string is truncated or silently discarded. Each page has at most ten whole items. Follow
`nextOffset` in that same section; `offset === total` returns a terminal empty page, and offsets
past the total are invalid. An item that cannot fit produces `REVIEW_PAGE_TOO_SMALL`, never an empty
success with a repeating cursor. `maxBytes` bounds the result object, not the duplicated MCP envelope.
The batch tool's `maxBytes` continues to bound the exact batch separately from its compact summary.

Exports include the warning manifest even with no findings. Collect both sections to assemble a
complete export, and compare source/revision and warning counts/hashes across pages. If run-state
limitations change between requests, restart collection against the new manifest; no multi-page
transaction or durable saved report is implied. The original-source representation stays `@1`:
the unreleased hosted response/paging contract changed, not the inspected source or evaluator tools.
`coverageScope:"parsed-paragraph-triage"`, `sourceVerification:"not-wired"`, `humanDecisions:false`
and `sourceEdits:false` separate those capabilities. Whole claims and core-provided bounded context
remain together; a page too small for an item returns `REVIEW_PAGE_TOO_SMALL`, never truncation or a
nonadvancing success cursor. No raw archive is returned.

All operations check database owner/live/current-head and raw/derived hashes before and after work.
Errors include `OWNED_REVIEW_NOT_FOUND` (foreign/missing/expired/restarted), `OWNED_REVIEW_STALE`
(old revision or invalidated snapshot), `OWNED_REVIEW_LIMIT`, `OWNED_REVIEW_BUSY`,
`REVIEW_FORMAT_UNSUPPORTED` (including PDF), `SOURCE_REVIEW_UNAVAILABLE`, `SOURCE_ROOT_MISMATCH`,
`REVIEW_PAGE_TOO_SMALL`, `INVALID_INPUT`, `CANCELLED`, `OWNED_REVIEW_UNAVAILABLE` and shared core
assessment errors. Snapshot invalidation disposes the run. State caps at eight global/four per owner,
expires after one idle hour and is not restored after restart. A separate eight-global/four-owner
metadata-only gate authorizes the requested current ready ZIP before retiring only that owner/project's
obsolete snapshot/hash runs present when the preflight began; delayed reads cannot evict later admitted
runs. Forged, foreign and historical targets cannot evict valid runs. Active
plus archive-loading reservations retain the eight/four caps. No durable report or human endpoint.

## Paper provider

`src/connectors/papers.ts` defines a shared live/offline `PaperProvider.search({ signal }, { query, limit })`.
Results reuse `paperSchema` and `usageSchema` unchanged, with explicit retrieval status, warnings,
publication-date metadata and fault/latency counters. This is a provider contract for Radar, not a
new HTTP/MCP endpoint or a ranking result. See [OpenAlex](history/platform/openalex.md) for budgets and integration.

## Opt-in local source retrieval

The [source retrieval contract](citation-review-source-retrieval.md) defines
`rai-source-snapshot@1` and the five-tool `rai-cited-source-review@1` extension.
`review:mcp --source-snapshot=...` explicitly selects a bounded host file; it conflicts with
live/fixture modes. Default eight-tool registration remains unchanged.

With `--serve --source-snapshot=...`, fresh request transports share one cited-review
manager for the runtime's review sessions. Source selections, inspections and report
bindings therefore survive separate HTTP calls. Review ID, draft generation and
source-binding checks continue to refuse cross-review and stale selections.

Source-text windows are hash/version/UTF-16-bound selections; abstract windows are explicitly
abstract and cannot become full-text SelectedPassage objects. Existing-citation verification
does not require an invented gap. Scope/materiality fields remain host semantic proposals,
with inconsistent absence/problem requests refused rather than silently relabeled.

Cited reports have separate pairs/warnings sections, ordered warning hashes, exact complete
warning-item pages and advancing cursors. Read all sections for a complete export. Row and
constant metadata sizes are included in structured-payload budgets; oversize results fail
explicitly. A source-grant change fences pending cited replies even if the same grant is restored.
The independent frozen CLI gap port is not a shared remote revocation/ownership service.

Retrieved windows require explicit selectionId on inspection; omitting it does not select a
previously read window. Pair reports retain bindingId and followUp (null for direct inspection,
otherwise parentEvidenceId, parentMarker, parentQuote and hop) so exports preserve original-source
lineage and coverage denominators. Parent quote/marker offsets use the inspected parent text.
Preferred metadata observations are deduplicated by candidate identity before their bounded limit.

## Experimental assertion review

The opt-in [paragraph experiment](citation-review-paragraph-workflow.md) provides
`rai-paragraph-local-mcp@1` over `rai-paragraph-workflow@1`: context, inspection, atomic submission
and selected-key syntax previews. Actual review receipts are reusable only in that profile;
the six-tool assertion profile retains assertion-specific receipts. Catalog drift, foreign IDs,
stale generations and inexact quotes fail. Native schema errors return static codes, bounded
trusted field paths and checkpoint without reflecting rejected values. Evaluator option
`actionProfile: assertion-batch-actions@1` allows eight literal sequential calls with original
budgets and stops on the first failure. Legacy default action shapes remain unchanged.

The [assertion workflow](citation-review-assertion-workflow.md) defines the separate six-tool
`rai-assertion-local-mcp@2` profile (version 1 remains historical). Strict nested inputs, revision/generation fences, monotonic
inventory refinement, terminal assessments and whole-item paging are required. Inventory
manifests identify exact bindings in the separate `assertions` report section; export both.
Declared accounting does not certify semantics or acceptance. Existing profiles are unchanged.

Context section `checkpoint` projects bounded current IDs, outstanding counts, latest inquiry,
budget and exact-item offsets; optional assertionId never revives obsolete bindings. Suggestions
are navigation, not authorization or evidence. Mutation errors may include this projection;
SDK schema errors need an explicit checkpoint read. No new tool is registered.
The evaluator's optional workflow port requires matching frozen `reviewState` pins. It injects
current checkpoints and exports the complete snapshot through the existing private recorder,
including failed/partial runs. No implicit filesystem sink or backend inference is introduced.

## Experimental source acquisition

The [discovery-first contract](citation-review-discovery-first.md) adds an injected
`createSourceAcquisition` port: `search`, `lookup`, `read`, `verify`, `exportSources` and diagnostics
`context`. These are domain/application APIs, not newly registered MCP tools. Observations retain
provider, actual versions/dates, bounded abstract preview/continuation, opaque IDs and optional
primary consistency results. Unknown canonical identity stays readable but cannot be invented for
export. Query/observation/byte ceilings, stale-binding fences and static errors apply. Snapshot
lineage describes available text and actual provided ranges, without semantic approval.

`prepareArxivSourceText` explicitly prepares one trusted-host-selected versioned source. Success
returns snapshot, manifest/hash and scope. Preserve them together: generic `rai-source-snapshot@1`
alone does not carry PDF warnings. A fixed-route bounded transport feeds the unchanged extractor.
No arbitrary URL, default registration or hot grant extension is provided. Evaluator protocols may
explicitly identify `split: frozen-validation`; historical exposed protocols remain unchanged.

### Consolidated release corrections

- A successful exact selected lookup can return `selectedObservationId` and `selectedPreview`
  when discovery lacked an abstract. Read/export that separate observation; the original query,
  record and retrieval time remain unchanged. Identity and any arXiv version must agree.
  Retention caps yield an explicit limitation rather than silently replacing the discovery text.
- Invalidated acquisition `context()` retains counters, limits and binding status, with empty
  observation/verification arrays. Diagnostics cannot serve retired preview text.
- The experimental assertion controller rechecks its binding after awaited recorder writes and
  at dispatch. Counters increment when adapters start. If the draft changes during outcome
  publication, the original event remains and an `outcome-invalidated` event records the stale
  result; consumers must honor that invalidation. The returned review is null and the workflow
  binding is false. Historical first outputs are never rewritten.
- A current owned checkpoint save reclaims that owner's unreadable checkpoints for the selected
  project under the existing owner/project locks, before count/byte admission. Other projects,
  current reports and existing 20-report/10 MB owner ceilings remain intact. Reclamation commits
  only with a successful save; stale saves still fail. The live source and its hashes are rechecked.

### Experimental selected-source preparation

`evals/agents/targeted-source-inspection.ts` reuses an injected current source search port for a
literal clause in up to three host-selected works. It returns at most two new complete windows,
skips ranges fully covered by caller-supplied delivered intervals of the same source/hash, and
fences revision/generation/scope around asynchronous calls and serialization. Search attempts,
omissions, timeouts and static failures remain explicit. The caller owns authentic delivery and
ownership/grant receipts. The [model comparison](citation-review-selected-source-results.md)
rejected automatic literal-query preparation as a default despite fewer model actions.

`evals/agents/source-navigation.ts` projects heuristic exact heading lines/read offsets from
trusted already selected snapshots, with source identities/hashes and whole-entry byte limits.
It is navigation, not an evidence receipt, semantic assessment or complete table of contents.
The caller binds the stateless projection to the current draft/source lifecycle before delivery.
Both helpers are experimental evaluation APIs, not additions to hosted/default MCP catalogs.
No backend inference, arbitrary URL registration or source-grant expansion is introduced.
The section-map treatment also failed its four-family retention gate and stays outside defaults.

## Uncited-draft branch

The `codex/uncited-draft-workflow` experiment reuses the existing review/evidence/preview and
separate operator/export contracts. It accepts a supported project with a selected, referenced
empty bibliography; it does not add a hosted catalog, infer author approval or create an
unselected bibliography. Generic newly generated keys use the verified work identifier set,
including explicit arXiv version, rather than a claim-specific evidence ID. Multiple accepted
claims can reuse that entry; evidence IDs remain separately bound to each claim and passage.
Existing bibliography keys are preserved. Distinct metadata under a shared generated key still
blocks group acceptance atomically. The frozen Fairmeta smoke key scheme is unchanged.
Generic new entries render canonical DOI/arXiv identifiers from that same set, preventing a
case-only DOI variant or wrapped arXiv identifier from creating a false entry conflict.
`--uncited-fixture` is a synthetic offline panel/MCP demonstration, incompatible with live or
snapshot-source mode. An unaccepted preview never inserts a citation into `proposedSources`.

Generic templates also support fully assessed plain-text clauses ending at a comma, semicolon
or colon, with the punctuation included in or immediately after the exact claim span. They
insert only the citation, preserving surrounding prose and the configured punctuation placement.
Support remains bound to that clause. Partial compound support, ambiguity, stale evidence,
literal math and macro/optional-argument positions still withhold a preview. These bounded
checks do not implement a general TeX parser. Fairmeta retains its sentence-only restriction.

## Experimental compact paragraph coverage

`evals/agents/compact-paragraph-coverage.ts` is a local evaluation transport helper.
`issueCompactCoverage(draft, requestId)` retains canonical IDs, revision and native
preparation digests on the controller; only `reviewer.paragraphIndex` is the compact
model index. Preserve the full manuscript, context and preparation limitations in
the surrounding request. The model reports one explicit assessment per `p1`–`pN`.

`admitCompactCoverage(currentDraft, issued, dispatched, proposal)` rechecks the
current snapshot and actual captured request/index, rejects incomplete or altered
label sets, and maps exact labels back to canonical IDs without changing report
text, notes or order. A caller must obtain current authorized draft/source state,
capture the actual outbound request and commit coverage through the appropriate
existing service. Admission records proposed assessments; it does not establish
scientific correctness, hosted ownership, researcher acceptance or applied changes.
This helper adds no hosted/default tool or implicit model call. See the
[development result](citation-review-cue-routing-results.md).

## Ordinary supporting PDF contract

Native `rai_review_source.searchTerms` recognizes exact DOI and arXiv identifiers (including
an explicit arXiv version and exact identifier URL spellings). These route to existing
Crossref/arXiv resolver ID operations, bypassing title discovery. Returned identities must
match; a pinned arXiv version requires an observed matching version. Index evidence remains
abstract-only. No new provider, arbitrary URL fetch, PDF permission or backend model is added.
Cache reuse requires the full normalized search phrase or exact identifier identity; an
unversioned arXiv request refreshes the index rather than reusing a cached pinned revision.

See [supporting-PDF intake](citation-review-supporting-pdfs.md). Signed-in GET/POST `/api/citation-projects/:projectId/papers` returns visible page text/section choices or adds an owned permitted PDF. DELETE `.../papers/:paperId` withdraws it. Mutations compare current snapshot, project version and monotonic source generation; server extraction and source bundles preserve original manuscript bytes. Active/saved review and download authority includes this generation. `rai_project_review_open.sourceGeneration` is optional for compatibility and included by the portal. No upload or researcher-decision model tools are added.

Native browser exports prepare the current reviewed file asynchronously, then show an explicit Download prepared file control. The second click invokes host delivery synchronously. The private one-use URL stays in the adapter; its displayed handle/version/kind and expiry must still match. Decisions, newer reviews and disposal discard prepared delivery. A refusal never automatically tries another delivery method.

## Native manuscript batch continuation

`rai_review_record` accepts optional `includeNextBatch:true`. After saving the
explicit assessments, it returns the same bounded work payload as
`rai_review_work`, including the next batch, exact remaining prepared count and
current record arguments. The returned batch is not assessed automatically.
Omitting the flag preserves the separate work/record flow. The public work entry point retains at most five units for cached older tool schemas; larger returned batches require the new record option. A repeated identical
saved packet does not duplicate coverage or findings. Existing owner, version,
current-source and final authorization checks remain authoritative.

### Native evidence handoff and saved-write receipt

Manuscript coverage and evidence outcomes are separate. Current panels derive each
finding's optional evidence status as unchecked, reviewed, unavailable, or budget-limited
from the saved proposal outcome. Unavailable and budget-limited outcomes leave the
unchecked queue, are counted separately, and block new acceptance even if wording and
a supporting receipt accompanied the outcome. Existing recorded decisions are preserved.
A reviewed outcome does not establish scientific support.
After complete coverage, pending unchecked concerns keep traversal in
`verify-evidence`, pointing to a source read and then an evidence-outcome proposal.
Rendering a panel does not clear that work or issue finish guidance. Researcher
dismissals and deferrals are preserved; Accept still requires a validated edit.

If optional next-batch retrieval reaches the passage-byte limit after a successful
assessment save, the tool returns the authorized saved checkpoint plus nonretryable
`nextBatchError:REVIEW_LIMIT` and exact remaining coverage. It does not return an
end-of-text batch or imply that the remaining text was assessed. Identity, current
source and version publication checks still run; other errors retain their refusals.

### Oversized manuscript scope after reopening

Available review units are derived from the exact saved passage bytes on every
read. An unassessed unit that cannot fit alone inside the unchanged 24,000-byte
packet bound is unavailable scope, not remaining prepared work. The original
unit/text and original total remain stored. Assessed units, findings and decisions
are retained. Panel, work, source handoff and restarted services use the same
availability calculation, so a reopen cannot recommend the permanently failing
read. If no readable unit exists, the panel requires input rather than reporting a
complete empty review. Exact previously issued prefixes remain accepted; a
truncated new packet is still refused. The next-packet error receipt remains a
defensive fallback, with final publication guards unchanged.
