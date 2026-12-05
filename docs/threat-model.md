# Lightweight threat model

December 5 source-storage change retains a 1 MiB extraction ceiling inside the existing
1,000,000-byte reachable-source preparation budget. It does not broaden file origin, path,
ownership, archive, execution or per-call text permissions. The private saved-card compatibility
projection changes only an evidence status label; it preserves provenance, version checks,
the explicit budget reason and blocked acceptance. See the [audit](submission-readiness-20261205.md).

Publication adds only static public product/policy/support pages and an explicitly configured,
plain-text domain-verification token. These routes expose no projects, manuscripts or identity
data and retain the host-origin fence. Public pages run without scripts under a restrictive CSP.
The operator's approved support contact is public; OAuth secrets and reviewer credentials remain
outside the package and Git. The public PKCE client ID is configuration, not a user identity.
The separate Codex client is registered for its pinned loopback callback. The owner also approved
that exact callback on the existing ChatGPT client for Jad's existing configuration. Both client
IDs remain allowed; OAuth scopes, per-owner mapping, revocation and PKCE fences are retained.
No DCR or wildcard callback is enabled by the publication code. Missing acceptance remains pending.

Native decision acknowledgments are not transaction outcomes: storage, version or not-found
errors can follow an already stored action during final verification or reauthorization. The
controller uses the existing owner/handle/capability-bound read to resolve that uncertainty;
it neither invents an unsaved result nor automatically repeats the write. Authentication and
source invalidation retain their existing blocking recovery, and explicit retries keep the
original action/version/idempotency binding.

Package reads are anchored to the invoked checkout's canonical root. Every input component
below that root is checked for junctions/symlinks, and its resolved path must remain contained;
this covers metadata and fixture files as well as collected skills/assets. Legitimate aliases
above the root do not widen this boundary. Private dotenv variants are rejected regardless of
Git ignore status and filename case, as are case aliases of denied private directories.
All public input files must be regular files in the selected source HEAD, preventing ignored
logs and other untracked local material from bypassing a clean Git-status check. Explicit
private evidence receipts are read separately and never collected into the public ZIP.
Free-form gate evidence is also excluded from readiness artifacts and stdout; only gate
statuses are serialized. A changed package origin requires an explicit issuer and client ID,
preventing a release endpoint from silently inheriting the staging OAuth registration.
Existing output-path/link checks and explicit private-field refusals remain in force.
These controls do not replace reviewing the actual file/hash manifest or the clean release.

The retained legacy rehearsal treats child stdout/stderr and transport errors as private.
Its startup failure report includes only fixed failure categories, numeric child exit status,
allowlisted signals/startup codes and observed output lengths/hashes with stream-completion
markers. Only a bounded 16 KiB stderr
prefix is inspected; no raw output, environment, URL, error message or configuration value is
serialized. Success output and the existing readiness deadline remain unchanged.

Native source selection parses exact DOI/arXiv identifiers into existing fixed resolver calls.
Supplied identifier URLs are not fetched or followed. Direct lookup must match the requested
identifier and any requested arXiv version; a self-consistent wrong result is insufficient.
Every supplied arXiv version marker in the record ID, separate version field and observed URL
must agree, even for a fresh unversioned request. Missing markers are not inferred; a pinned
request still needs its version in the observed URL. The same guard applies before exact
provider admission and after selecting a retained cache record.
Cached unrelated text cannot satisfy a multiword query through a shared common word, and
cached pinned revisions cannot impersonate an unversioned current lookup. Supplied source
identity and abstract inspection remain qualified; no publisher full-text verification is implied.

Citation-package availability is bounded literal preamble analysis, never TeX execution. Executable
grouped `\endinput` limits only that file after its current line, including its closing braces;
masked definitions/comments/verbatim and conditional/body-only declarations grant no availability.
Saved incompatible citation commands are refused rather than silently repairing accepted edits.
Both citation-package admission and native recovery authority conservatively bound a possibly
executed literal conditional `\endinput` after the current line. No branch is evaluated; masked
examples remain non-execution, and a child reached only after a file stop cannot grant recovery authority.

Native selected-source recovery adds no I/O or identity capability. Literal dependencies can
link one already selected file to one safe in-memory archive path, using an exact basename or
one final numeric duplicate-name suffix. The existing masked parser inspects all selected TeX
fragments, including unlinked ones, for competing declarations. Ambiguity, uninspectable source,
traversal, duplicate candidates and case/Unicode/file-directory collisions cannot choose a file.
Original upload names and unchanged hashes stay in the explicit binding receipt. No source command,
manuscript file, DOI or identity is fabricated; no filesystem/network/TeX execution is added.
Only selected plain-source intake invokes this rule; original ZIP/PDF and GitHub paths are unchanged.
Qualified upload directories are immutable; suffix normalization is permitted only in place.
The native authority view withholds conditional/math declarations and conditional-only include
reachability without evaluating conditions or changing legacy parser semantics. Nested/unbalanced
scopes fail closed; `newif` declarations do not themselves open a conditional scope.

## Embedded ChatGPT review

Downloaded HTML uses a pure fixed template with escaped manuscript/source text and a restrictive
document CSP. It loads no scripts, fonts, images or external assets; explicit source links use
the existing public-source allowlist and suppress referrers. The renderer emits no owner IDs,
capabilities or private receipts. Saved repository provenance is escaped text without an outbound
link. Human-readable labels do not infer new evidence or decisions; exact text and
qualification/locator details remain available. Export and ticket redemption keep
their existing owner/current-source/version fences.

Finding groups and automatic navigation are presentation only. A ready correction requires
the existing validated acceptance flag and a real edit for the manuscript format; assistant
prose and coverage cannot confer acceptance. Dismiss/follow-up reuse authenticated,
version-bound reject/unresolved requests. Navigation consumes a confirmed saved decision,
never a click or optimistic host snapshot, and creates no second write. Manual navigation,
uncertain saves, stale sources and foreign review replies retain their existing authority
boundaries. No persisted report, original manuscript or model tool is changed by grouping.

Compatibility hydration reads capabilities only from private host result metadata, including
documented explicit MCP envelopes. Public `toolOutput`, message text and widget state cannot
supply authority. Public/private handle/version conflicts and ambiguous envelopes fail closed;
late compatibility state cannot replace a standard result or hide a standard error. The card
remains a snapshot until existing server owner/capability revalidation succeeds, and a response
for another handle is rejected before adapter broadcast. No latest-review lookup, automatic
import/reset, human decision or new transport authorization is introduced.

The public binding locations are `review.ref` and `result.review.ref`, matching the MCP
server's summary contract. Flattened public refs grant no compatibility exception. Every
simultaneous private metadata representation is validated and compared, including its parsed
panel contents and capability; a wrapper cannot hide a conflicting flat or full claim.
Explicit `status: "error"` / `isError: true` in known public result/envelope locations vetoes
hydration. This does not infer errors from arbitrary fields or introduce another auth transport.

The static `ui://rai/citation-review-v4.html` resource and its compatible v3, v2 and v1
saved-card aliases contain no private manuscript data.
Anonymous discovery permits only the exact static resource. Private model operations require
current OAuth ownership; app decisions also require a purpose-bound signed capability held in
private tool metadata. Version CAS, final authorization and monotonic source-generation checks
prevent stale or foreign mutation, including same-byte restoration. No tool/model verdict is
researcher approval. The app-only decision boundary assumes the host keeps private tool-result
metadata and widget-held capabilities out of model-visible content. If the host exposes that
channel to the model, possession of the capability no longer distinguishes an app action from
a model action. The capability channel is not proof of physical human presence.

The component renders untrusted text as text and permits only safe web links. The bundled UI
loads no external scripts or arbitrary network resources. Native host file URLs are transient,
allowlisted, public-address-pinned downloads. GitHub intake restricts provider origins, pins the
commit and validates archive paths without executing repository code or using local credentials.
Private selected-file handoff proves the transferred files, not a complete repository inventory.

Native public title discovery checks both fixed indexes and rechecks bounded candidates before
sharing the three-result cap. ArXiv candidates retain their observed source-URL revision through
recheck even when a DOI is present; another or unknown requested revision cannot supply its text.
The same per-search dispatch ceiling, provider pacing/deadlines and caller cancellation apply.
Index abstracts remain untrusted, abstract-only evidence; neither identity nor a quote authorizes
a researcher decision. Native HTML selection accepts an explicit HTTPS path on a configured
exact hostname, without query strings or credentials. The bounded downloader pins a public DNS
answer for TLS and refuses redirects. The parser reads inert document text and does not load
scripts or subresources. A receipt binds retrieved text to the selected URL; a conflicting
canonical address is refused. Page-declared metadata is not independent identity verification. Exact-version arXiv PDF
retrieval uses a separate exact-host downloader with the same DNS and redirect rules.
The tool rechecks the canonical identifier and requested version against the arXiv index before deriving the path. It validates
the bytes and extraction, binds receipts to the PDF hash and physical page, and preserves
abstract-only scope when extraction fails.

Export attachments use a short-lived one-use bearer URL outside model-visible content, tied to
the originating OAuth authorization and current saved review version. Native host download is
preferred; direct attachment fallback opens no project dashboard. Logs omit capability paths and
provider URLs. Deletion purges stored review excerpts/decisions. See
[ADR-0018](adr/ADR-0018-chatgpt-native-review.md) and the independent authority tests.

Explicit direct attachment delivery uses ChatGPT's no-redirect link extension when present,
preserving the server-issued URL without accepting arbitrary return URLs at the download route.
Standard link support remains available on other MCP hosts. A host refusal never silently invokes
another delivery method; only the user's explicit recovery action issues a fresh ticket.

Project deletion removes supporting-paper originals and private projection/identity
rows, including withdrawn versions, within the existing owner/project transaction.
The deleted project record blocks late publication without retaining extracted page
text or filenames as tombstones. This does not establish backup/media erasure.

The opt-in supplied-source profile treats `rai-sources.txt` as untrusted data in the authorized
owned ZIP. It grants no tool-defined permission or approval. The full archive raw hash and current
snapshot fence source-only changes even when the TeX/BibTeX revision is identical. The five
owned cited wrappers reauthenticate, then recheck current snapshot authority before output.
The signed-in cited report applies the same serialization fence. Imported metadata retains
explicit replay provenance. It cannot attest a fresh provider response.

The experimental [paragraph profile](citation-review-paragraph-workflow.md) is local selected-corpus
tooling, separate from hosted authorization. Reuse requires retained actual receipt/window IDs,
exact quotes and current revision/generation/catalog. Scope drift fails before cache reuse or
submission and after async work; this is not a hosted change-and-restore revocation epoch.
Atomic composition cannot leave partial decisions after rejection. Semantic judgments and human
acceptance stay separate. Schema errors expose static codes/trusted paths, never rejected values
or exception messages. Batch calls do not interpolate handles or repair failures. Exclusive relay
publication requires a matching request and preserves first bytes. Citation previews are syntax,
not support, placement or edit permission.

Hosted review v3 composes owned snapshot authority with the existing evidence/preview engine.
Only browser-session routes with exact origin and CSRF can invoke the operator decision capability;
the recorded actor comes from verified credentials. MCP can save existing decisions but cannot
create one. Browser authentication is a channel, not proof of physical human presence. Model
support labels and validated quote positions are still proposals, not scientific ground truth.

Raw headers, authorization values, URLs and request bodies remain excluded from logs. The hosted
MCP octet-stream exception validates a single bounded UTF-8 JSON discovery message against the
SDK before normalizing its media type for the SDK. It cannot dispatch a tool call or batch.
Supplied credentials still require read scope and revocation checks. The host, origin, query,
session and Accept checks still apply. Logs retain the mapped original media class. Browser and
upload routes use their own parsers. Evidence pages recheck owner, current revision and exact
claim binding before delivery.

Open source evidence lives in the current page only. A late response must match the active snapshot,
review, revision, generation, claim and evidence hash before its text can render. The page clears
source text when these bindings or its authorization change and redraws decision controls from the
latest report. An expired browser can resume a validated project or review GET through the encrypted
one-use login transaction. External URLs and extra destination parameters are rejected. The known
ChatGPT tracking field is removed before admission. The callback cannot replay a decision request.

An unlinked title-search record cannot veto an exact DOI or pinned arXiv record merely because
another publication has different metadata. It remains an explicitly unverified alternative,
never an inferred work alias or inspected text for the requested source. Contradictory metadata
carrying a requested identifier, explicit arXiv version differences and absent exact evidence
remain blocking controls.

The November 29 staging connection keeps five-minute access tokens. The operator explicitly
authorized rotating refresh tokens limited to one hour total and 15 minutes idle for its existing
ChatGPT client; dashboard readback and renewed consent are separate deployment evidence. The
backend still checks scope, owner, expiry and durable revocation per operation. Refresh does not
create researcher decisions or extend an old source revision's authority.

Private checkpoints are bounded, owner-filtered and tied to immutable raw/derived hashes. Writes
serialize owner/project admission, recheck active owner status, and enforce monotonic save
sequence and assessed coverage.
Per-statement, lock and cumulative query budgets prevent a delayed automatic checkpoint from
silently holding the authorization locks beyond its intended work budget. Budget failures retain
the earlier durable checkpoint and leave current progress explicitly unsaved.
Reads require the active source; deletion removes private
reports in the project deletion transaction. Active state is ephemeral. Failed writes are visibly
unsaved and retain recoverable guidance. Host text uses textContent; no private data enters static
HTML/assets/logs. Public metadata is an explicit adapter; private source-grant revocation and cited
verification remain separate #144 integration gates, not implied by this public adapter.
The branch-only first-assessment checkpoint reuses those same journal locks and revision checks,
with authority checks after the assessment, before saving, and before returning. It makes only
one automatic attempt per run, with a five-second wait; late storage acknowledgment cannot mark
newer guidance saved. Storage failure preserves accepted coverage as explicitly unsaved, while
source changes, cancellation and authorization failures still block successful output. No
researcher acceptance or source edit is created. Saved partial guidance requires a fresh engine
after restart and remains inaccessible to another owner or after a draft change.
An in-flight SQL transaction may outlive that wait and hold locks needed by reauthorization.
If that authority check fails, output is blocked and the active run is dropped; no recovery
guarantee overrides ownership checks. The patch does not add SQL transaction cancellation.
Public discovery observations are unverified and ineligible for support or citation preview.
Selection uses a server-held ID bound to the claim, active generation and review. The selected
metadata goes through the existing exact identity and scope checks. Search and verification share
the public dispatch cap, and oversized discovery responses return an explicit limit.

The default release process/image is the managed-identity citation-project host. Historical
local-token workflows require explicit legacy commands and separate configuration. This
separation does not authorize sources or prove actual ChatGPT integration. The anonymous local
review panel remains loopback-only and cannot become the hosted decision channel.

## Citation-review boundaries

Development pilot responses are untrusted bytes. The scorer bounds files, decodes strict UTF-8 and
rejects duplicate keys and non-JSON numeric constants before awarding any labels. It verifies frozen
input/gold/prompt hashes and emits only aggregate metadata. A parser correction must preserve original
answers/scores, record its new version/hash and disclose its timing; it cannot become a retroactive
pre-inference freeze or researcher adjudication.

The #141 foundation is a local developer integration, not a public multi-user private-draft service.
MCP receives only selected draft text and bounded host proposals. Source text is untrusted data,
never instructions or permission. Host/model attribution labels are reported metadata, not identity
authentication. The host supplies a unique session ID; model tools cannot establish human approval.

The evidence adapter retrieves server-held prepared evidence by ID; never accept a model-supplied
replacement evidence object. Validate exact quotes and claim/revision bindings. Source identity,
access scope, semantic support, and a human decision are independent. Do not fetch arbitrary
model-provided URLs or run LaTeX/shell commands from manuscript text.

A loopback panel must validate bind address, Host, Origin, content type, body limits, and a
human-channel CSRF capability; do not expose that capability to MCP/model tools. Local processes
running as the operator remain trusted. Export/preview is not remote document writeback.

`--serve` adds a loopback `/mcp` route to that panel so several local MCP clients share one
session store. It keeps the panel's bind, Host and loopback checks, refuses any request carrying
`Origin` or `Sec-Fetch-Site` before authentication, so a web page cannot reach it, and requires a
bearer token compared in constant time. The token comes from `RAI_REVIEW_MCP_TOKEN` or a per-user
file created with mode 0600 outside the repository, and it is never printed or logged. Any
process able to read that file, or the client config holding it, can call the tools as the
operator's MCP client. That is the same trust as the stdio case, not authentication of a person.
The route exposes only the eight model tools. It never exposes the operator cookie, CSRF value or
decision routes, so a tool caller still cannot accept, reject or apply edits. All clients share one
session store and one public-index request budget, so one client can read or exhaust what another
uses. That is acceptable only because every client acts for the same local operator. Evidence is
bounded per claim and per review. Extra discovery leads are dropped with an explicit limitation, so
one broad search cannot use up the review.
The separate owned-intake app implements authenticated remote transport, ownership, bounded temporary
file fetching and durable upload storage. These controls are not inherited by local review sessions;
the owned source-review bridge adds separate binding checks below. Actual ChatGPT acceptance remains open.

OpenRouter keys stay outside tracked files and outside the plugin host path. Pin provider/model
and privacy settings, bound requests, sanitize errors, and retain unknown-charge reservations.
The API runner and adapter cap complete encoded requests at 64,000 bytes before reservation or
dispatch against a fixed 100,000-input-token allowance. The framing margin assumes at most one
token per encoded request byte; it is not universal upstream billing assurance. Reconcile actual
charges and block unknown costs. Bounded report pages must advance or stop explicitly when an
exact item cannot fit; deferred lists stay visibly unshown, with full results retained server-side.
The cost ledger must never contain credentials/prompts/private manuscript text. Do not log raw
tool inputs, provider exceptions, temporary download links, or CSRF capabilities.

## Owned source-review bridge (#150)

Source-ZIP v2 resolves the literal root within the already bounded archive, then admits only the
complete reachable TeX/BibTeX projection (64 files / 1 MB including paths). Projection cannot change
include resolution, citations or warnings, so excluded archived files cannot silently remove an
ambiguity. Original archive bytes and excluded counts are retained; source content never executes.
Legacy snapshots retain their versioned all-file projection to avoid rebinding saved approvals.

Private source ZIP reads require owner/live/current-head SQL admission, not caller-supplied draft,
filesystem or URL access. Raw/extraction hashes and document/project/snapshot IDs bind each run.
Full source has its own representation hash/root/parser limits: a truncated intake extraction does
not attest all original review text. Safe parsing writes/executes nothing and invokes no provider or
model. PDF remains unsupported for this source bridge; filenames/text/host labels remain data.

Each operation checks authority before and after work. Changed/deleted/hash-mismatched snapshots
block output and abort/dispose the engine, including prepared asynchronous results. Foreign run IDs
do not disclose existence. Capacity reservations precede asynchronous loading. Stale-run reclamation
is limited to same-owner/project entries present before its metadata preflight, preventing a delayed
old-head response from evicting a newer admitted run. Idle expiry/restart has no implicit durable
rehydration. Pages bound output without cutting claims/context.
Long source paths can inflate parser warning metadata beyond a report budget. Hosted surface `@2`
uses count/hash descriptors in repeated summaries and an explicit warning-page locator; complete
origin/message records remain available through the same authenticated, source-fenced report/export
tools. Counts preserve entries across origins. Pages either advance with whole strings or return an
explicit size error. Warning hashes bind ordered content, not semantic validity or approval; fixed
product limitations stay visible. Export requires collecting both sections with matching manifests.

The hosted adapter exposes only paragraph triage. It has no local `decide`, `edit` or `applyAccepted`
capability and mounts no anonymous operator panel. Project import, host assessment, complete paragraph
coverage or unreviewed export cannot create approval or establish semantic support. Amir's standalone
verification/passage-selection queues and authenticated researcher decisions remain separate ports.

## Owned project intake boundary (#143)

The [implemented intake slice](citation-project-intake.md) is a separate entry point, not a public
exposure of the anonymous local review panel or the old platform workflows. Browser OIDC and hosted
MCP JWTs resolve validated issuer/subject to one stable internal owner; email equality and model
inputs cannot link/select accounts. MCP verifies issuer, resource audience, signature, allowlisted
client, scope and local revocation. Browser mutations require session, CSRF and exact origin. HTTPS
cookies, strict portal CSP, exact Host admission and bounded proxy trust constrain the HTTP boundary.
Actual ChatGPT connection and browser acceptance are not established by synthetic provider tests.

| Boundary                                | Implemented controls / limit                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host-selected file -> network           | Native file metadata is untrusted; exact configured HTTPS hosts/443, with a default-off native-only regional family option. All DNS answers must remain public and the TLS address pinned. No redirects, caller headers, arbitrary fetch, local paths or URL persistence. Empty exact list plus the default false option disables native downloads; portal upload is independent. |
| Upload -> parser                        | Signature/media/byte limits, safe ZIP validation, bounded PDF pages/text and source-file selection. No OCR, TeX execution, external resource fetch or backend model inference. Document text grants no capability.                                                                                                                                                                |
| Authenticated owner -> storage          | Parameterized owner/project predicates and composite constraints; private raw `bytea` and extracted payloads are absent from list/detail/status responses. No foreign exact-match oracle.                                                                                                                                                                                         |
| Retry/concurrent uploads -> publication | Owner advisory lock, atomic inserts, bounded quotas/aliases, request-hash conflict checks and rollback. Explicit target selection handles uncertainty; exact historical reuse cannot rewind active content.                                                                                                                                                                       |
| Worker -> immutable derivation          | Bounded local queue, 60 s lease, random token CAS, original/derived hash/config binding, live owner/project recheck. Old/expired completion cannot publish. Storage errors retain uncertain state; status polling can reschedule after restart.                                                                                                                                   |
| Project delete -> late retry/worker     | Purge bytes/extracted text/title/filenames; hide all artifacts; minimal ID/hash/key tombstones reject resurrection and late publication. Backup/media erasure is not proven.                                                                                                                                                                                                      |
| Diagnostics -> operational logs         | Static errors/metadata only; no raw document text, temporary file URLs, provider exceptions or identity/model secrets. Identity encryption keys stay in private environment configuration.                                                                                                                                                                                        |

The native-only `RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS=true` policy admits the anchored
`^oaisdmntpr[a-z0-9]{1,14}\.blob\.core\.windows\.net$` family and the observed Codex hostnames
`sdmntprdenmarkeast.oaiusercontent.com` and `sdmntprpolandcentral.oaiusercontent.com` in addition
to configured exact hosts. These are exact endpoints observed through authorized ZIP and PDF
provided-file transfers; no other
`sdmntpr` hostname, sibling subdomain or general `*.oaiusercontent.com` wildcard is admitted.
Both Poland Central and Denmark East account names were observed in actual failed native transfers;
this is not a published vendor host inventory. Azure account names are customer-chosen in a global
namespace. A matching prefix, public IP or valid Azure TLS certificate does not prove OpenAI account
ownership, file identity or source authenticity. The rule only permits bounded network egress;
file metadata/content remain untrusted. Exact Codex host admission also provides no scientific
source or file-content attestation. The flag defaults false, is absent from model inputs, and
is not passed to raw GitHub/PMLR fetchers. No general Azure wildcard or region inventory is inferred.
URL validation, all-public DNS, pinned TLS, redirect refusal, all budgets and final authorization
checks continue after host admission. See [configuration and primary references](citation-project-intake.md).

Project creation is a requested application write, not citation acceptance. Import states and
extraction hashes prove neither semantic support nor review completeness. The current extractors
always return explicit partial scope (`PDF_TEXT_ONLY` or `SOURCE_LITERAL_ONLY`). There is no model
approval tool. The source-review bridge binds ephemeral runs; future durable run/decision storage must bind
owner/project/document/snapshot/revision and invalidate changed-draft artifacts.

Intake persistence/restart and owner isolation have real PostgreSQL tests; one HTTP/JWT/portal/worker
integration uses synthetic login/download ports. This does not prove a deployed OAuth consent flow,
native-file authority, actual browser usability, autonomous durable job recovery, or horizontal worker
resumption. Connected-provider scopes/revocation/freshness, explicit ZIP multi-root selection, and owned
review-run persistence remain separate work in the [product plan](citation-review-product-plan.md).

Stored-text retrieval reuses owned snapshot validation and returns one exact located block slice,
bounded by UTF-8 bytes with UTF-16 locators and immutable hashes. Draft text remains untrusted data;
the read-only tool grants no citation support, coverage or approval. Unavailable text is explicit.
Production readiness checks all required table privileges as well as the existing excess-right
guard. The deployment grant script adds only named identity/intake grants and preserves existing
grants; it creates no login, password, provider access, queue access or approval capability.

The artifact scorer validates complete case-file/hash bindings before its matched-settings gate.
Recorded model/provider, code/runtime/tool-view, source and budget pins are artifact provenance,
not independent proof of actual execution or human approval. Missing or invalid pins exclude a
family from paired estimates without dropping any condition outcomes. Prices and ceilings contain
no credentials; the gate compares planned settings and does not certify equal external ledger
headroom. See the [pairing contract](citation-review-capacity.md#scoring-runs).

## Exploratory study boundary

Exploratory study tools receive only strict reviewer claim/passage records, with case-local search,
hash-bound exact locators, bounded requests and no network/model access. Synthetic passage IDs and
lexical cues cannot establish publication identity or semantic support. The data/scoring CLI pins
the full plan and artifacts, separates evaluator labels from uploaded files and retains every
planned outcome. Actual UI first replies remain ignored and hash-bound; fixture tests and model
outputs never become human approval. This is attached-output assistance, not authenticated native
ChatGPT MCP acceptance. The full run contract is in the [study protocol](citation-review-prompt-study.md).

## Earlier platform analysis

## Assets

Unpublished research; PI/student email content; applicant/student PII; OAuth access/refresh tokens;
collaborator communications/contact history; API/model secrets and billing; Project Profile
facts/provenance; approval/run records.

## Trust boundaries

| Boundary                       | Risks                                          | Controls required                                                           |
| ------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------- |
| ChatGPT/MCP client → RAi       | Spoofing, broad tools, client injection        | Fixed local launch identity; per-call owned project checks; strict DTOs     |
| University mail provider → RAi | Malicious email/attachments, OAuth faults      | Least privilege, provider abstraction, token vault, limits/untrusted labels |
| Academic APIs → RAi            | Poisoned abstracts, ambiguity, rate limits     | Sources, identity validation, deadlines/bounded retries                     |
| RAi ↔ model providers          | Private-data disclosure, invalid output, spend | Approved/minimal context, egress controls, schema validation/budgets        |
| RAi ↔ database                 | Unauthorized reads, injection, replay/leaks    | Parameterized ORM; scoped roles/encryption/transactional approval           |
| Human → consequential action   | Wrong actor, stale content, replay             | Authenticated content-bound single-use approval                             |

Retrieval is not trust. Source/model/client instructions cannot expand tools, grant permissions,
or stand in for human approval.

## State and abuse cases

Implemented: local per-user project authorization, owner-scoped parameterized SQL, atomic version
updates, strict DTOs, bounded dispatch/cancellation, sanitized provider errors/output validation,
private request/errors omitted, allowlisted metadata, untrusted text and loopback Compose/non-root app.
Authorized manual EML now checks core owner/project/attestation and byte/MIME limits, discards HTML,
rejects attachments and persists only untrusted subject/body with digested source identity. Composite
foreign keys and unique owner/identity constraints enforce association isolation and import races.
No EML content grants capabilities or supplies consent. The caller's authorized:true is an attestation,
not independent third-party consent evidence. New tests cover injection, no fetch, private logging
and real PostgreSQL import persistence. Sender headers are not authenticated by DKIM/SPF.
Production Radar/draft/review bindings and PostgreSQL atomic proof consumption are now implemented;
see [workflow review](history/platform/workflow-review.md). Proof issuance is limited to a trusted authenticated TTY
command with exact-content display; no tool/HTTP issuance or token output exists. Hash-only proof
storage and owner/project/version/hash/expiry checks are tested with races and rollback. Terminal
content rejects control/format sequences. TTY access is a local trust boundary, not proof of identity.
The TTY check blocks piped or scripted approval, but a pseudo-terminal can satisfy it. The review command
therefore authenticates with a separate review credential kept in `.env.review` and verified against a SHA-256 in `.env`;
servers never load it and refuse to start with it. That credential guards the operator command, not the database: any process
with `DATABASE_URL` can call the repository or write the tables, and scoped database roles for agent processes
are the real fix (future work).
Missing: institutional auth, production TLS, token vault and scoped runtime DB access policy.
Normal client/model credentials never establish human review. A human proof must be issued separately,
bound to actor/project/draft/version/hash/expiry and consumed transactionally by the integrated repository.
Generic adapters and post-run version checks do not prove transactional approval replay protection.
Trust labels alone do not stop injection; arbitrary custom log strings may leak.

Platform tests exercise forged identity/project, no-send capability, untrusted source text,
malformed provider output, private logging and timeouts using labeled doubles.
EML injection/no-network, model action-field rejection and atomic approval replay now have tests.
All demo MCP children receive a selected-credential allowlist without a dotenv reload; regression
tests cover review/other-owner/cloud credential exclusion. The combined local bootstrap `.env` is
operator-owned, not safe to expose to an agent. File/database access remains a trusted boundary.
Future tests include Scout same-name collisions, new fetch-tool SSRF and scheduled-job delivery.
Validate outbound destinations before fetch tools; never execute external code/shell/HTML instructions.
Use separate runtime/migration roles and rotated scoped credentials.

Review on each connector/transport/data/effect change. On disclosure, stop processing, revoke
credentials, preserve sanitized evidence, notify privately, and add a regression/failure row.

## Selected source-snapshot development boundary

The local shared HTTP runtime reuses its cited-source manager across requests.
The manager's existing review-ID, draft-generation and source-binding checks still
isolate selections, discard obsolete workspaces and refuse changed source scope.
It is created per runtime, with no process-global or cross-runtime session registry.

The optional cited-review extension reads a trusted operator-selected host snapshot before
startup. Model arguments cannot add a source, select a filesystem path, fetch a URL, populate
the frozen metadata cache or create approval. Source text/reference mappings are inert data.
Pinned work/version, exact text hashes and offsets bind issued windows to later assessments;
they do not prove that a supplied text belongs to its claimed publication or semantically supports it.

Check draft generation and cited source binding before/after asynchronous work. Latch observed
revocation so regrant cannot release a pending old reply. Keep complete parser warnings behind
bounded hashed pages; never suppress a warning to satisfy a response cap. Host file reads and
serialized source/model views have independent byte limits.

This local source-snapshot CLI is not multi-user authorization or a durable remote store.
Its gap port is independently frozen; a hosted composition must share authenticated
owner/source/revocation lifetimes across gap and cited paths before exposure. Scope-ground
fields are declarations, not a semantic oracle, and final model prose can still ignore a rejected
proposal. Evaluate that prose separately; no model-produced artifact is human acceptance.

Admitting a retrieved window is not selection for a later claim. Require its selectionId rather
than silently upgrading an omitted selection to full text. Deduplicate repeated metadata before
candidate limits, and retain counted binding IDs plus exact follow-up parent edges in exports;
otherwise consumers could confuse retrieval observations, direct citations and source chains.

## Experimental assertion profile

The opt-in single-review stdio composition loads operator-selected draft/source files before
startup. Tools cannot select paths/URLs, register grants, replace drafts, apply edits or create
acceptance. There is no public listener. Publication labels and source ports are trusted local
inputs; hashes establish internal consistency, not publication authenticity. Hosted ownership,
shared revocation and durable reports are outside this profile.

Materiality, ownership, support and credit remain host proposals even when exact spans validate.
Explicit unknown parts cannot become full support, but a host can still omit or misjudge facts.
Expose that remaining risk. Quotas bound calls and state. Private evaluator first-byte captures
are separate from telemetry and do not establish real researcher feedback.

The version-2 assertion context checkpoint is a projection of current retained state. It does
not attest semantic truth, grant source access or revive stopped inquiries. Source/draft text
remains untrusted even when embedded in a question. Exact passage inspection is still required.
The optional evaluator state port is a trusted controller dependency and must refer to the same
workflow as its tool adapter; matching hashes alone do not attest independent server ownership.
It requires pinned review/revision/generation/catalog before inference and fences drift before
subsequent dispatch. Error-envelope checkpoints are not trusted by the evaluator: it reads its
own port after sanitized recoverable failures. Full reports go only to the deliberately supplied
private recorder, never a model-chosen file, telemetry, stderr or MCP stdout. Report collection
is an engineering artifact and cannot create researcher acceptance. No restart durability or
hosted authentication is established by this local state/export feature.

## Explicit discovery and selected PDF preparation

The [discovery-first port](citation-review-discovery-first.md) retains provider observations before
optional primary consistency checks. An observation/verified ID is not semantic support or a grant.
Opaque observation IDs bind the local acquisition revision/generation/scope. Observed drift latches;
restoring a previous head does not promote a late response. Unknown identity does not erase text,
but no fabricated canonical identity may be exported.

The selected-PDF adapter is trusted-host composition only. Derive one allowed arXiv PDF URL from a
consistent explicit version; metadata URLs/model text cannot redirect acquisition. Bound bytes,
time/pages/text with the existing worker (no OCR, external resources or TeX execution). Worker
isolation is not an OS sandbox. Check raw/text hashes, page coverage and exact unit offsets. Keep
partial extraction, unavailable tails and graphics/table/reading-order limitations alongside every
derived snapshot; a snapshot without its manifest does not attest full-paper evidence.

Acquisition does not mutate an active review's catalog/grants. Freeze a new selected snapshot before
creating a new review. Public metadata/PDF access is not a hosted ownership or revocation service.
Private evaluation capture uses an explicit directory, fixed public routes, pre-dispatch intent,
bounded decoded streams, cancelled abandoned bodies and static failures. Unknown interrupted
dispatch/cost remains unknown. No provider credentials, private draft or arbitrary error text belongs
in these public transport logs. No default network/model/telemetry path is introduced.

The consolidated controller treats recorder awaits as revision boundaries too: dispatch requires
a fresh binding and a late draft change explicitly invalidates the published outcome. Stale
acquisition diagnostics expose counters only. Newly fetched selected abstract text has its own
record/query receipt and retrieval time; metadata consistency cannot transfer text across an
unconfirmed arXiv version. Journal reclamation is restricted to unreadable checkpoints of the
same credential-derived owner and locked project; it grants no historical read or cross-project
delete capability. Normal code-owner review remains separate from agent validation.

## Experimental selected-source projections

The literal inspection helper trusts the injected source port and caller's delivery history.
It validates current corpus identities and exact source tuples, bounds complete output, and
fences current revision/generation/scope around asynchronous searches. It cannot authenticate
a fabricated caller-provided receipt or a forged current-binding callback. Hosted reuse must
derive these from owned server state and preserve revocation/invalidation; new untrusted adapters
also require an allowlisted serialized shape. The helper is not a hosted access-control boundary.

The section-map projection reads already permitted snapshot strings and returns exact heuristic
heading lines and offsets under a whole-entry cap. Source/manuscript text remains untrusted;
headings confer no authority and cannot be cited as inspected supporting passages. Missing
headings do not establish absence, and extracted text does not attest complete visual coverage.
The trusted caller fences its source/draft binding before delivering a retained projection.
Neither projection adds network/model calls, a default catalog entry or a new source grant.

## Uncited-draft branch

Claim-independent generated bibliography keys identify the same verified identifier set, not
semantic correctness or author intent. Explicit version distinctions remain; the identifier-set
hash does not assert that differently described aliases have been globally deduplicated. Existing
key collisions and divergent entry text are rejected before a second acceptance is recorded.
This change shares a bibliography entry across separately bound evidence artifacts; it grants
no cross-claim evidence authority. Empty-bibliography fixtures use only declared offline records.
They cannot become evidence of human approval, live identity validation or better citation quality.

Generic clause previews extend only the punctuation boundary; they do not weaken support or
operator requirements. New clause placements are refused inside literal math and optional
arguments as well as braced groups. These are bounded syntactic checks, not TeX execution or a
complete macro-language parser, and they cannot establish support for the adjacent clause.
For a missing-credit finding, the generic formatter creates a preview only after the same claim,
source, attribution and placement checks. Acceptance remains a separate authenticated decision.

## Experimental compact coverage labels

Short paragraph labels are request-local pointers, not authority. The local
evaluation helper binds them to the current draft revision, full native
preparation, captured request identity and exact transmitted index. It rejects
cross-request/stale reuse, altered pointers and missing/duplicate/unknown labels;
untrusted report text cannot create implicit coverage or modify source text.
The controller remains responsible for genuine request capture, current owner and
source grants, scope limitations and the existing coverage commit. Passing a stale
snapshot as current is not prevented by a stateless helper. Structural admission
does not validate semantic review or approve a patch. The helper is experimental
and introduces no default catalog, network/model call or new source grant.

The owned MCP POST route records a static rejection code and allowlisted media class for
HTTP 400, 406, 413 and 415. The diagnostic uses the application logger without request bindings.
Media parameters and unknown values, request body, credentials and URL are excluded.
Parser and authentication behavior are unchanged.

## Researcher section source download

The selected line range is interpreted only against reachable owned TeX bytes with original
offsets. Batch and approval handles remain tied to the review and revision and evaluated
against the owner and current snapshot. Out-of-scope text used as nearby context cannot acquire
assessment credit. The new ZIP is an authenticated browser POST with origin and CSRF guards.
Binary responses explicitly reauthenticate the browser subject and recheck the current owned
draft before sending. The archive includes only changed source copies from accepted edits, with
bounded UTF-8 entries and validation of relative paths, file/directory collisions, case and
Unicode aliases, and Windows device names. The saved-source route matches the stored owner,
review, draft revision and snapshot, verifies accepted previews with the shared citation formatter
and confirms the same checkpoint and snapshot after browser reauthorization. Active review JSON
rechecks the bound run and current upload after final browser reauthorization. Saved report JSON
rechecks the exact stored checkpoint and current upload at the same boundary. Replacing only the
supplied paper text invalidates earlier responses even when the TeX revision is identical.
Supplied metadata can establish consistency with the uploaded record. The evidence payload identifies
that basis and the review page labels the match as lacking independent identity verification.
Drafts, evidence and reports never grant model-side approval or write access to original files.

## Supporting PDF intake

Authenticated browser upload requires exact origin, CSRF and an explicit permission assertion. Server-held PDF identity and projection cannot be selected by a model-authored asset ID. Original bytes, extraction/config/version, physical-page and text hashes stay owner/project bound. Deterministic worker/page/text/time limits and per-owner/global worker bounds constrain extraction; no OCR, fetch, model or credentials are added. Monotonic source generations fence every active/saved review and output, including same-byte restoration. Final HTTP reauthentication precedes current-source checks; binary download guards remain explicit. Supplied identity is never publisher verification. See [source contract](citation-review-supporting-pdfs.md).

## Review presentation boundaries

Available-text completion is a display of exact saved assessed/prepared counts, not permission,
source identity verification, citation support, whole-document completeness or researcher approval.
Unknown legacy counts remain unknown. Continuation controls capture the displayed handle/version
and recheck that reference and coverage before sending. Changing the reference invalidates the
pending UI attempt; late success, error and cleanup cannot affect a newer review or attempt.
All existing host authorization, version, source-generation, private-capability and export guards
remain authoritative. Added/removed word emphasis uses text nodes and semantic markup, never
document-authored HTML. It reproduces the exact proposal strings and cannot create a source edit
or enable a no-op acceptance. Host-neutral visible copy does not rewrite stored protocol markers
or introduce new connection, network, upload or identity privileges.

## Native assessment continuation boundary

Requesting `includeNextBatch:true` after an assessment save reads one bounded next
batch from the same owned review. It runs no model, creates no researcher decision
and grants no additional source access. Current-source and final publication checks
still apply. Returning text never adds assessed units; the next exact batch still
requires explicit assessments. Host cancellation and user stops remain effective.

### Evidence-stage and optional-read publication guards

Evidence outcomes are derived from saved review state and never create researcher
approval. Unchecked work excludes researcher-dismissed or deferred findings. An
unavailable outcome is not contradiction, and a reviewed outcome is not support.
Only the specific next-packet `REVIEW_LIMIT` can return a successful assessment
receipt after optional retrieval fails. Final identity, source and version checks
still gate that response; cancellation, stale state and storage failures are not
converted into save receipts.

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

## Developer usage metrics (opt-in)

`RAI_USAGE_METRICS_FILE` enables a local append-only JSONL record of hosted MCP
tool calls for developer evaluation (`docs/usage-metrics.md`). It is unset by
default. Events are built from an allowlisted schema: tool name, timing, outcome,
static error code, coverage/decision counts, decision action and export kind.
Calls refused at the `/mcp` edge (OAuth, rate/capacity limits, SDK input
validation, unknown tool) are recorded by static code only; the refused
arguments and SDK message text are not stored.
Subjects, review handles and owned review IDs are stored only as keyed HMAC-SHA256 pseudonyms;
the key is derived with HKDF from the active encryption key and never written.
Manuscript, evidence and query text, titles, filenames, URLs, project/snapshot
IDs, tokens and UI capabilities are never recorded. Pseudonyms are linkable
within one key, so the file is still private research data: keep it outside Git
(`.rai-usage/` is ignored) and out of shared logs. A failing or slow sink cannot
change, delay or fail a tool result. The file has no retention job; delete it
with the pilot data.

## Adaptive assessment request bound

Hosted JSON MCP requests have a shared Fastify/SDK 256 KiB aggregate cap to carry adaptive
20-unit assessment packets. Non-JSON and octet-stream compatibility discovery remain capped
at 32 KiB. Existing 16-request concurrency, actor rate limits, deadline, scopes and per-tool
text/metadata/count budgets remain in force. A payload beyond the aggregate limit is refused
before the tool executes; no partial assessment is represented as saved.
The JSON 413 response includes static one-unit recovery guidance. Reissuing work checks the
same owned, current checkpoint, and saving still requires the exact replacement batch ID and
every issued unit.
