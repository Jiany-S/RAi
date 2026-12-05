# Application Failure Matrix

December 5 submission regressions:

| Failure                                                          | Required behavior                                                                                                    | Evidence                                                                                        |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Ordinary source project exceeds the old 128 KiB extraction store | Preserve selected text within the existing 1,000,000-byte source budget and unchanged per-call limits                | Red/green processor regression; unchanged authorized ZIP retains 53 blocks / 204,493 text bytes |
| An older saved v4 card receives the new budget status            | Keep its private panel readable with the budget reason and acceptance disabled; retain distinct stored/model outcome | Actual MCP SDK against the original closed status enum in `chatgpt-review-continuation`         |
| A legacy saved source snapshot has only a truncated excerpt      | Review exact original archive bytes, preserving BOM/CRLF and text beyond the excerpt                                 | Explicit legacy extraction fixture with recomputed receipt hash in `owned-review`               |

Submission audit follow-up: reopening a legacy evidence-budget stop can retain an
older generic blocked reason even though the original stop reason is stored. The
panel now derives the visible unavailable/budget reason for every unaccepted
proposal, including already-blocked proposals, without rewriting saved state or
changing the panel schema accepted by cached clients. The workflow regression
reconstructs the service and verifies the preserved checkpoint and budget reason.

## Public installation and publication

| Failure                                                                          | Required behavior                                                                                            | Evidence                                                                     |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Plus install or actual save/export has not been exercised                        | Retain pending/failed acceptance; Pro, CLI, fixtures or catalog checks cannot pass this gate                 | `docs/publication/plus-acceptance.md`, package readiness                     |
| Domain challenge is absent or contains line breaks                               | Expose no proof route until configured; return only the exact public token                                   | `publication-http.test.ts`                                                   |
| Privacy retention or operator approval is missing                                | Keep notices labelled drafts; require both retention disclosures for approved policies                       | `publication-http.test.ts`                                                   |
| A public package includes local-profile instructions or credentials              | Copy only the native workflow allowlist; reject private fields/material and retain hashes                    | `publication-package.test.ts`                                                |
| A changed package origin lacks an explicit OAuth issuer or client ID             | Refuse before artifact writes; require both settings and retain the unchanged staging control                | custom-origin controls in `publication-package.test.ts`                      |
| Private gate evidence is supplied while preparing shareable artifacts            | Evaluate the bound receipt privately; serialize only gate statuses, without copying free-form evidence       | private-marker regression in `publication-package.test.ts`                   |
| An allowed package directory is reached through an intermediate junction/symlink | Refuse linked descendants and canonical input paths outside the authorized root before producing the ZIP     | intermediate-input controls in `publication-package.test.ts`                 |
| Git ignores a dotenv variant inside a packaged directory                         | Refuse `.env.*` and equivalent case variants before reading or publishing their contents                     | synthetic-sentinel controls in `publication-package.test.ts`                 |
| An ignored or untracked non-dotenv file appears in an allowed package directory  | Require regular-file membership in the selected source HEAD before reading public bytes                      | ignored-log and untracked-sentinel controls in `publication-package.test.ts` |
| Reviewer login, video or verified identity is absent                             | Prepare artifacts without claiming submission readiness; directory installation is checked after publication | `scripts/prepare-publication.mjs`                                            |

Native exact source lookup: DOI/arXiv queries previously entered title discovery and cached
common words could intercept a different paper query. Exact IDs now bypass title discovery,
check returned identity/version and retain abstract-only scope. Wrong/unknown versions,
missing abstracts and unavailable existing providers yield no usable evidence. Regression
controls cover direct dispatch, identity mismatch, cross-version cache isolation, durable
record serialization and arbitrary-URL refusal. These are offline engineering checks; the
original Plus source-retrieval failure and fresh deployed acceptance remain separate.

| Native title-discovery failure                                            | Required behavior                                                                                                     | Check                                                         |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Three Crossref abstracts occupy every result slot before arXiv is queried | Query both providers, verify their bounded candidates independently, then interleave at most three returned abstracts | `chatgpt-title-source.test.ts`                                |
| ArXiv title hit has a DOI or loses its observed revision at recheck       | Use the observed arXiv source-URL revision, not its DOI or bare work ID; reject another/unknown requested revision    | `chatgpt-title-source.test.ts`                                |
| Shared dispatch cap is exhausted or provider callbacks lose caller scope  | Keep the unchanged per-search ceiling, independent counters and provider pacing; do not invent missing evidence       | `chatgpt-title-source.test.ts`, `chatgpt-pmlr-source.test.ts` |

These title controls are offline engineering checks and do not replace the retained original
live failure, semantic validation or fresh native acceptance of a deployed revision.

Exact arXiv selection refuses conflicting record versions across the separate version field, versioned
identifier and observed URL, including retained cache entries. Consistent and absent-marker
records retain their existing behavior without invented versions. Direct matcher and actual
service/cache controls preserve the first conflicting-provider failures; the default arXiv
adapter was already consistent, so these controls establish no live wrong-paper result.

## Retained legacy rehearsal startup

| Failure                                              | Required behavior                                                                                                                                                                  | Check                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Compiled REST child exits or cannot spawn            | Fail with static child-exit/spawn classification and numeric exit/safe signal metadata; never wait for an exited child during cleanup                                              | `rehearsal-startup.test.ts` |
| Live child never becomes ready                       | Retain the 15-second startup gate, one-second request deadline and 100 ms polling; distinguish refusal, timeout, HTTP unavailability and other transport failures                  | `rehearsal-startup.test.ts` |
| Child output contains private data or excessive text | Drain streams, retain at most 16 KiB of stderr for allowlisted startup-code classification, and report only lengths/hashes/static metadata; preserve the successful rehearsal JSON | `rehearsal-startup.test.ts` |

These diagnostics explain a failed engineering rehearsal; an isolated startup pass does not
replace the complete `pnpm verify` gate or establish native/human acceptance.

## Correction availability

| Failure                                                                           | Required behavior                                                                                                        | Check                                                                                           |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| A blocked finding has no prepared edit, or the model repeats its original wording | Show No correction available and the precise reason; no identical comparison or no-op acceptance; retain saved decisions | `chatgpt-review-client.test.ts`, `chatgpt-review-workflow.test.ts`; synthetic preview cases 4–5 |
| Only a bibliography or other source file changes                                  | Show the real source-file comparison, with exact text, instead of duplicate unchanged manuscript wording                 | client and workflow checks; synthetic preview case 6                                            |

| Native selected-source failure                                                                  | Required behavior                                                                                 | Check                                                      |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Library exposes `references(1).bib` for literal `references.bib`                                | Link only one matching upload/target; preserve all bytes and show original-name/path/hash receipt | `chatgpt-source-layout`, actual SDK `chatgpt-native-files` |
| Flattened nested include/Bib path                                                               | Link only one safe literal path and matching basename; preserve source commands                   | `chatgpt-source-layout`                                    |
| Duplicate candidates, competing targets, root/file ambiguity, case/Unicode/file-directory alias | Keep original paths and report ambiguity; never choose by traversal order                         | `chatgpt-source-layout`                                    |
| Dynamic/traversing argument, malformed fragment, cycle, missing bibliography-list member        | No guessed path; retain explicit partial/needs-input and missing warnings                         | `chatgpt-source-layout`                                    |
| Original ZIP/PDF or GitHub project                                                              | Bypass native layout recovery and retain original bytes/paths                                     | manuscript-files and GitHub/archive checks                 |

## ChatGPT-native review prototype

| Failure                                                                               | Required behavior                                                                                                                                            | Check                                                               |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Report content contains markup, unsafe source URLs, long passages or all 200 findings | Escape all supplied text, admit only existing public-source link targets, retain complete text and every decision; render a self-contained readable document | `chatgpt-review-report.test.ts` and report browser checks           |
| Report is generated repeatedly, or downloaded after ownership/source changes          | Same saved panel gives identical HTML without mutation or inference; retain current-authority checks before/after export and at download                     | `chatgpt-review-report.test.ts`, `chatgpt-review-authority.test.ts` |

| Failure                                                                       | Required behavior                                                                                                                                              | Check                           |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| A concern has no usable edit, a no-op edit, or a blocked proposal             | Keep it in Needs review with Dismiss/follow-up; only a validated real edit enters Ready corrections; coverage and concerns do not imply verified errors        | `chatgpt-review-client.test.ts` |
| A decision is clicked but not confirmed saved                                 | Retain the selected finding through intermediate snapshots, failures and uncertain confirmation; advance once only after the existing authority check succeeds | `chatgpt-review-client.test.ts` |
| The user navigates during a save, undoes a decision, or reaches the last item | Preserve manual navigation and Undo selection, respect both filters, skip decided findings and show an honest end-of-view message                              | `chatgpt-review-client.test.ts` |

Native decision outcome: a successful store write can be followed by a failed confirmation read,
a concurrent saved-version change or a post-action identity mismatch. Storage/version/not-found
codes retain an uncertain outcome until the existing owned read confirms it; no automatic write
replay is allowed. `chatgpt-review-client.test.ts` drives these real service/MCP/bridge paths and
retains same-key retry, failed-read, authentication and stale-source controls.

| Host lifecycle failure                                                                                                | Required behavior                                                                                                               | Check                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Host already hydrated private result but sends no replay notification                                                 | Bootstrap the exact supplied card and revalidate it through the existing server read before enabling decisions                  | `chatgpt-host-bootstrap.test.ts`, real bridge/controller composition in `chatgpt-review-client.test.ts` |
| Late/split globals, stale version or ambiguous private envelopes                                                      | Wait for matching metadata, retain version fences and let standard results/errors take precedence                               | `chatgpt-host-bootstrap.test.ts`                                                                        |
| Tool output forges authority, private capability is invalid, refresh returns another handle, or render omitted handle | Grant no model-supplied authority; refuse failed/mismatched revalidation; keep explicit intake without guessing a latest review | bootstrap, bridge/controller and existing server authority/capability tests                             |

Canonical render/generic checks compare `review.ref` and `result.review.ref` against private
state. All simultaneous flat/full/wrapped private panel and capability claims must agree;
incomplete or conflicting claims and unsupported flattened public refs are refused.
Explicit public/envelope error markers veto hydration despite valid stale metadata; absent
public output still permits metadata-only snapshots followed by server revalidation.

These are controlled lifecycle regressions, not proof that a particular live conversation supplied
a render handle or saved findings. The user's empty-window report still needs an actual-host retry.

Native layout recovery additionally preserves explicitly supplied directories, withholds all
conditional/math declaration authority and conditional-only child reachability, and distinguishes
`newif` declarations from branch openers. Balanced/nested/unbalanced, next-unconditional and
byte-preservation regressions are in `chatgpt-source-layout-boundaries.test.ts`; original ZIP/PDF
and pinned GitHub paths bypass this recovery view. The base parser remains unchanged.

| Failure                                                                                  | Required behavior                                                                                                                                                                      | Evidence                                                                                                                             |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Model supplies a forged app capability, foreign review or researcher approval            | Refuse private state/decisions; keep capabilities outside model-visible results                                                                                                        | `chatgpt-review-authority.test.ts`, `chatgpt-ui-capabilities.test.ts`                                                                |
| Double click, uncertain save or out-of-order response                                    | Bind retries to the exact action/version; show saved only after confirmation; preserve newer state                                                                                     | `chatgpt-review-client.test.ts`, `chatgpt-review-store.test.ts`                                                                      |
| Supporting source changes, is withdrawn, or is restored byte-identically                 | Invalidate old review/proposals/decisions/downloads with monotonic generation                                                                                                          | `chatgpt-review-authority.test.ts`, `chatgpt-review-store.test.ts`                                                                   |
| PDF text is partial or source access is unavailable                                      | Keep page/extraction limits and unresolved questions visible; export a report, not a rewritten PDF                                                                                     | `chatgpt-review-workflow.test.ts`                                                                                                    |
| Accepted LaTeX export uses an incompatible command or loses binary assets                | Use the existing manuscript formatter; preserve imported originals and accepted-only changes                                                                                           | `chatgpt-review-workflow.test.ts`, independent HTTP export/compile receipt                                                           |
| GitHub URL is ambiguous, private access is absent, DNS stalls or archive is unsafe       | Reject through bounded static errors; no ambient developer credentials, execution or arbitrary fetch                                                                                   | `chatgpt-github.test.ts`, `overleaf-zip.test.ts`                                                                                     |
| App download is reused, expired, revoked or source/version changes after issuance        | Return no bytes; a valid single use rechecks authority                                                                                                                                 | `chatgpt-downloads.test.ts`                                                                                                          |
| ChatGPT adds a return query to a one-use artifact link despite supporting standard links | Prefer documented `openExternal` with `redirectUrl:false`; keep the server's exact-ticket/no-query fence; do not retry a refusal through another method                                | `chatgpt-artifact-links.test.ts`, `chatgpt-downloads.test.ts`; retained native ced1 direct-delivery failure                          |
| ChatGPT advertises native download but repeatedly returns `isError`                      | Use the trusted helper-based direct preference as the initial choice when available; generic hosts stay native-first; each user action obtains a fresh receipt and attempts one method | `chatgpt-host-bridge.test.ts`, `chatgpt-artifact-links.test.ts`; retained root-run native errors and subsequent direct file receipts |

Native source-selector refusal retains the static `PMLR_URL_REFUSED` code and a fixed canonical
publication-URL recovery hint. A subsequent exact original selection retrieves its bounded PDF
pages without using an unrelated title-search hit. No input URL or provider exception is echoed;
identity, access and source-generation fences remain unchanged. See `chatgpt-source-route.test.ts`.

A host download result with `isError: true` does not identify whether cancellation, denial or
another failure occurred. The panel and connection check say delivery was not completed, retain
explicit retry/direct-download recovery, and never attribute that result to a user action.
The trusted initial-method preference never changes in response to a failure or model/tool data.
Private URL validation and saved decisions are unchanged; explicit retries request a fresh receipt.

These are engineering checks. Actual ChatGPT rendering/file handoff and comparative scientific
quality must be recorded separately; local component behavior does not establish either.

The local 13-tool HTTP source-snapshot profile keeps one cited-source workspace
manager per runtime, alongside its shared review sessions. A source read followed
by inspection in a separate request retains the selection and report binding.
Selections from another review or draft generation remain invalid. The regression
is `citation-review-source-http.test.ts`; the eight-tool HTTP test is a separate control.

## Ordinary-manuscript PR review follow-up

| Failure                                                       | Required behavior                                                                                         | Check                           |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Read-only OAuth grant calls a supplied-source read tool       | HTTP preflight and registered tool require rai:read; writes remain refused                                | citation-read-scopes.test.ts    |
| Inactive citation or include follows endinput                 | Use the same active traversal for packages and citation conventions; accepted additions fall back to cite | owned-citation-template.test.ts |
| Slow supporting-PDF upload exceeds the ordinary read deadline | Allow the five-minute upload body deadline only for upload; reads retain thirty seconds                   | supporting-papers-view.ts       |

Project deletion purges active and retired supporting-PDF rows, including extracted
text, filenames and supplied identity. The real PostgreSQL supporting-paper regression
checks physical row removal and rejects context access or a late add after deletion.

## Owned permitted source text

| Failure                                                                        | Required behavior                                                                                                                     | Evidence                      |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Supplied metadata claims approval or carries unsupported fields                | Refuse the bundle and preserve the independent browser decision channel.                                                              | `owned-source-bundle.test.ts` |
| Only the source bundle changes while TeX remains byte-identical                | Invalidate old handles and exports through the owned archive snapshot. A later restore cannot revive them.                            | `owned-source-bundle.test.ts` |
| Gap inspection receives a foreign, revoked or mismatched source-window receipt | Refuse stale or foreign receipts. If the selected version lacks matching metadata, keep the gap unresolved without substituting text. | `owned-source-bundle.test.ts` |
| Same owner replaces sources during final MCP authorization                     | Recheck the current owned snapshot before returning private text.                                                                     | `owned-source-bundle.test.ts` |
| Admitted source metadata is large                                              | Preserve exact inspected text, bound display metadata with explicit omissions/count/hash, and keep the report saveable.               | `owned-source-bundle.test.ts` |

## Researcher section and accepted source download (#150)

| Failure                                                                         | Required behavior                                                                                         | Evidence                                                          |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Scope has unknown file, cuts a paragraph, or exceeds bounds                     | Refuse the selected run without silently widening. Count outside and unavailable parser units explicitly. | `owned-review-journey.test.ts`, `researcher-section.test.ts`      |
| Archive exceeds a bound, uses an unsafe path, or has a file/directory collision | Return a typed ZIP download error and keep guidance JSON available.                                       | `researcher-section.test.ts`                                      |
| Claim goes beyond inspected abstract, or operator rejects a source              | Leave the underlying concern unresolved and exclude it from accepted source copies.                       | `owned-review-journey.test.ts`                                    |
| No accepted edits, foreign owner, or CSRF fails                                 | Return a static error with no attachment bytes.                                                           | `owned-review-journey.test.ts`                                    |
| Browser session is revoked or draft is replaced during source download          | Block ZIP output. Byte-identical restored TeX cannot resurrect stale decisions.                           | `owned-review-journey.test.ts`                                    |
| Run stops after the first saved assessment                                      | Keep selected-scope partial coverage in the journal, require a new active run after restart.              | `owned-review-journey.test.ts`, `owned-review-checkpoint.test.ts` |

Replacing the owned source bundle during final browser authorization blocks active and saved JSON,
including when the TeX revision stays the same. A changed checkpoint also blocks stale saved JSON
from the same source revision. The supplied-source HTTP fixture covers both cases.

A saved report with current source binding and valid acceptances can reproduce the accepted source
ZIP after restart. A legacy report, a stale decision generation or a modified preview yields no
ZIP. The PostgreSQL journey checks exact bytes, and the checkpoint unit test covers legacy reports.

## Experimental compact coverage transport (#145)

These are local evaluation admission checks; hosted authorization and semantic
correctness remain separate. Evidence: `compact-paragraph-coverage.test.ts` and
[the development report](citation-review-cue-routing-results.md).

| Failure                                                               | Required behavior                                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Model copies an incorrect long canonical ID                           | Use request-local short labels; preserve the original failed attempt and test a new request separately |
| Label is missing, repeated, malformed or unknown                      | Reject the report; never infer assessments or fuzzy-match identifiers                                  |
| Current TeX/BibTeX, native preparation or transmitted pointer changes | Reject stale/altered bindings before canonical mapping                                                 |
| A same-revision report belongs to another request                     | Reject request/dispatch binding mismatch                                                               |
| Empty/truncated native index, blank report or blank note              | Refuse issue/admission with a static failure                                                           |
| Structurally complete report contains a wrong scientific judgment     | Keep structural and semantic outcomes separate; require scientific evaluation and researcher decisions |

## First-assessment checkpoint on the experimental branch

Scoped to #150 review-progress retention; these checks do not establish citation accuracy or deployment.

| Failure                                                                      | Required behavior                                                                                                                                                                     | Evidence                                                                  |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Engine is lost before optional evidence work or explicit save                | First assessed batch remains owner-readable as partial saved guidance; active engine is absent after restart                                                                          | `owned-review-checkpoint.test.ts`, PostgreSQL `owned-review.test.ts`      |
| Automatic checkpoint hits storage limit, outage or five-second wait deadline | If reauthorization succeeds, return accepted coverage, explicit unsaved state and static error; permit continuation and explicit save without replay                                  | `owned-review-checkpoint.test.ts`                                         |
| Storage contention also blocks required reauthorization                      | Fail closed and drop active state; the optional wait deadline does not cancel an SQL transaction or bypass the authority fence                                                        | `owned-review-checkpoint.test.ts`; actual SQL contention remains untested |
| Journal acknowledges after its automatic deadline                            | Do not clear unsaved state or mark later work saved; no repeated automatic writes                                                                                                     | `owned-review-checkpoint.test.ts`                                         |
| Draft changes or call is cancelled during automatic save                     | Return no successful stale assessment; preserve owner/current-revision fences                                                                                                         | `owned-review-checkpoint.test.ts`                                         |
| Portal poll overlaps a completed MCP save’s final authorization check        | Keep the current owner and source checks independent of the operation lock. Return the save result if access is current. Cancelling this final check leaves the active review intact. | `owned-source-bundle.test.ts`                                             |

## Citation-integrity evaluation prototype

This is an offline scorer contract, not a measured reference-audit or host capability.
See [the prospective evaluation decision](citation-review-evaluable-advantage-plan.md).

| Failure                                                                        | Required behavior                                                                    | Evidence                                                       |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Correct conflict label cites another work, wrong field, or undelivered receipt | Do not count grounded detection; retain unsupported accusation and missed target     | `citation_integrity_score.py` preflight and Python unit checks |
| Missing/duplicate/invented reference rows or stale revision                    | Keep the planned reference denominator; mark the task failed with zero primary score | `citation_integrity_score_test.py`                             |
| Invalid structured status or receipt                                           | Record a malformed failed attempt without crashing                                   | `citation_integrity_score_test.py`                             |
| Duplicate evaluator gold IDs                                                   | Reject the gold instead of silently reducing its denominator                         | `citation_integrity_score_test.py`                             |
| Unavailable lookup becomes a conflict/fabrication accusation                   | Count an unsupported accusation; access failure is not proof of an invalid work      | Synthetic preflight; zero model calls                          |

An older in-flight local-panel poll must not replace a newer operator decision or
draft selection. The shipped-script polling regression records a synthetic acceptance
through the real session engine, then releases an earlier report and checks that the
accepted result remains visible.

## Hosted review v3 (#150)

A successful read after a transient busy response clears that notice even when the finding page
is unchanged. Expanded source evidence stays visible; storage failures are not silently cleared.
The actual static-script fixture exercises the failure/recovery sequence and unchanged-page path.

Long evidence must remain navigable independently of finding rows, with advancing source pages
and one exact inspected text. The multi-lookup long-abstract and browser-script regressions check it.
The transport boundary test rejects non-JSON tool calls/mixed batches, invalid origins, malformed
and oversized bodies. The actual-account callback and five-minute expiry failures are retained
separately from the authorized bounded-refresh repair and later native retests. Public SDK
discovery does not complete actual-client acceptance.

Large-draft regressions exhaust 752 paragraphs through the actual SDK and retain explicit
unreachable counts above the 1,000-paragraph hosted cap. A report section's final page must not
end the paragraph sweep. Every accepted nonempty batch checkpoints progress when storage is
available; storage failure retains the batch as unsaved. Delayed older/equal-order writes and
owner disablement are rejected under real PostgreSQL locks. Deterministic budget tests separately
check statement/lock timeouts and release of authorization locks after checkpoint failure.

| Failure                                                                     | Required behavior                                                                                                                                                        | Evidence                                                                                                   |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Model bearer token or missing/wrong CSRF at operator decision route         | Reject; model tools cannot accept/apply                                                                                                                                  | `owned-review-journey` real SQL/HTTP/SDK fixture                                                           |
| Source revoked/changed during evidence preparation                          | Discard result and invalidate the active run                                                                                                                             | `owned-review-evidence` delayed retrieval control                                                          |
| Exact identifier record differs from an unlinked title-search manifestation | Inspect only the exact requested work/version; disclose the unlinked alternative, without asserting an alias. Same-identifier and explicit-version conflicts still block | `review-evidence-manifestations` and retained arXiv conflict controls; native development failure retained |
| Access token expires during native review                                   | Require legitimate reauthentication or an explicitly authorized bounded refresh grant; retain partial coverage and unresolved findings                                   | Actual five-minute failure, dashboard readback and reconnected native retry; no credentials in receipts    |
| Storage fails after a requested browser decision                            | Explicit storage error; mark active report/decision unsaved; retain downloadable guidance                                                                                | Failed-journal control and UI persistence labels                                                           |
| View refresh fails after a successful save                                  | Preserve the save confirmation and require a fresh view before submitting another decision for that source.                                                              | `owned-review-view` browser-script regression                                                              |
| Server restart                                                              | Saved guidance remains; no false active-engine resume                                                                                                                    | Real SQL restart fixture                                                                                   |
| Saved report outlives parser/intake session                                 | Preserve source descriptor and complete extraction warnings; flag legacy reports missing scope                                                                           | Warning-heavy restart/export regression and real SQL restart fixture                                       |
| New draft/deletion after checkpoint                                         | Reject old active suggestions; disable stale saved downloads; delete stored private reports on project deletion                                                          | SQL version/deletion fixtures                                                                              |
| Quote is absent/repeated or has invalid explicit offsets                    | Refuse support assessment or require disambiguation; do not guess offsets                                                                                                | Unicode/text-anchor and existing quote-validator tests                                                     |
| Hostile source HTML/policy text                                             | Render inertly; never submit a decision without a browser action                                                                                                         | Actual static-script DOM fixture                                                                           |
| Browser session revoked during a private response                           | Reauthenticate before serialization; no authenticated result after revocation                                                                                            | Browser-route serialization guard; actual-account test remains required                                    |

Release navigation defaults to the citation-project host and local citation MCP. Historical
platform launches require explicit legacy commands/profile/image target. Managed identity uses
a separate private env file; native file downloads remain disabled by default. CI builds the
citation runtime and separately rehearses retained legacy workflows, in addition to the citation
offline pair and Python study checks. These are engineering fixtures, not live-user acceptance
or model-quality evidence.

## Citation-review foundation

These are acceptance requirements for #141. The foundation validation report records which
executable checks have passed. A safe abstention remains an unresolved research task.

| Failure                                                                                  | Required behavior                                                                                                                                                                                                                     | Validation                                                                                       |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Omitted/invented paragraph IDs                                                           | Reject whole assessment atomically; no coverage credit                                                                                                                                                                                | Host review-core tests                                                                           |
| Changed/reverted draft or replayed batch                                                 | Reject stale/replayed request; invalidate evidence/previews                                                                                                                                                                           | Revision and batch tests                                                                         |
| Invented evidence quote or approval field                                                | Reject strict schema/quote mismatch; model never approves                                                                                                                                                                             | Host evidence and MCP boundary tests                                                             |
| Multiple accepted bibliography appends                                                   | Compose distinct entries deterministically; deduplicate identical same-key entries; reject conflicting keys and overlapping citation edits                                                                                            | `citation-review-appends` and UI regressions                                                     |
| Source/abstract unavailable                                                              | Show inspected scope and limits; never infer contradiction/fabrication                                                                                                                                                                | Evidence failure tests                                                                           |
| Existing citation has stale or no evidence                                               | Refuse host verdict; keep the occurrence counted as unchecked or unavailable                                                                                                                                                          | Cited verification tests (#144)                                                                  |
| Host resubmits an assessment for a judged cited pair                                     | Refuse replacement and retain the recorded verdict                                                                                                                                                                                    | Cited verification tests (#144)                                                                  |
| Cited occurrence is outside usable paragraph or queue limits                             | Report structural limits separately from unchecked occurrences                                                                                                                                                                        | Cited verification tests (#144)                                                                  |
| Several authorized excerpts for a cited work                                             | Require an explicit selection and reject mismatched sources                                                                                                                                                                           | Cited verification tests (#144)                                                                  |
| Source reference is nonlocal, cyclic or past the hop limit                               | Stop that follow-up and retain the direct citation and assessment                                                                                                                                                                     | Cited attribution tests (#144)                                                                   |
| Public search returns five metadata-only leads                                           | Discovery mode leaves dispatch capacity to refine terms. Verify one selected observation. A missing abstract leaves scope unknown.                                                                                                    | `citation-review-live.test.ts` and captured Gala transport replay                                |
| Foreign or superseded public discovery selection                                         | Reject the handle before dispatch, including after an edit restores the original text.                                                                                                                                                | `citation-review-live.test.ts`                                                                   |
| The same resolved work reappears through a different corpus or bibliography origin       | Give each immutable binding its own evidence ID. Repeating the same binding retains its assessment and preview.                                                                                                                       | `citation-review-ui.test.ts` and recorded query-refinement replays                               |
| Many weak bibliography candidates                                                        | Reserve bounded external discovery capacity                                                                                                                                                                                           | Host evidence discovery regression                                                               |
| Oversized/unsupported draft                                                              | Bound work and report partial coverage                                                                                                                                                                                                | Parser/core/transport limits                                                                     |
| Source-text instructions                                                                 | Treat as untrusted content; no widened capability                                                                                                                                                                                     | Strict tool schemas and adversarial fixtures                                                     |
| Foreign session / hostile local origin                                                   | Reject without leaking draft or issuing human decision                                                                                                                                                                                | Local Host/Origin/CSRF tests; remote auth gate separate                                          |
| Shared `/mcp` request without the token, with a browser `Origin`, wrong `Host` or GET    | Reject 401/403/421/405 before any tool runs; never expose the panel cookie, CSRF value or decision routes                                                                                                                             | `citation-review-mcp` two-client HTTP test and manual loopback checks                            |
| Second MCP client or a stdio copy starts while the shared server holds the port          | Clients share the one server and session store instead of starting their own; a second listener fails at startup without touching existing drafts                                                                                     | `citation-review-mcp` two-client HTTP test                                                       |
| One claim's discovery returns more leads than its share                                  | Keep ten leads per claim, report `discovery-lead-limit`, and leave room to verify selected leads; store verified evidence whole or not at all                                                                                         | `citation-review-evidence-limit.test.ts`                                                         |
| A review reaches 400 evidence records or a claim reaches 16                              | Refuse further inspection for it with `EVIDENCE_LIMIT`; keep stored evidence and existing assessments                                                                                                                                 | `citation-review-evidence-limit.test.ts`                                                         |
| Host stops after discovery and never verifies a lead                                     | The Review with MCP request lists search, verification, quoted support and preview as separate steps; unverified leads never reach preview                                                                                            | `citation-review-mcp-request.test.ts`                                                            |
| Local snapshot rejects public-index tool arguments                                       | Generate local search arguments from the configured evidence mode and assess the prepared passage. Keep public discovery and verification for the public index.                                                                       | `citation-review-mcp-request.test.ts`                                                            |
| Unknown billed model dispatch                                                            | Retain reservation, stop further spending, do not report zero                                                                                                                                                                         | Persistent OpenRouter ledger/transport tests                                                     |
| Foreign/deleted or unavailable snapshot text                                             | Authorize the snapshot first; return NOT_FOUND or TEXT_UNAVAILABLE without text                                                                                                                                                       | `citation-project-text-view` service/SDK tests                                                   |
| Invalid Unicode offset or insufficient text budget                                       | Reject; preserve exact stored text and never emit a nonadvancing cursor                                                                                                                                                               | `citation-project-text-view` Unicode/cursor tests                                                |
| Restricted runtime misses one required table grant                                       | Refuse production startup/readiness until every required CRUD grant exists                                                                                                                                                            | `citation-project-runtime-role` real PostgreSQL tests                                            |
| Foreign/deleted/old snapshot or head/hash change during work                             | Check owner/live/current/raw+derived binding before and after; block output and dispose invalidated state                                                                                                                             | `owned-review` unit/real-PG and `owned-review-mcp` actual SDK tests                              |
| Restart/expiry/concurrent session flood                                                  | Bounded metadata-only gate authorizes a current ZIP before reclaiming only same-owner/project stale runs present before that preflight; active/loading reservations retain eight/four caps; no newer-run eviction by delayed metadata | Capacity/race/forged-target controls, delayed old-head regression and real-PG five-revision loop |
| Truncated excerpt or PDF misrepresented as source                                        | Re-read/hash original ZIP, preserve UTF-8 source/root and separate representation; explicitly reject PDF                                                                                                                              | Fidelity/BOM/CRLF/beyond-excerpt and real-PG PDF regressions                                     |
| Report item exceeds budget                                                               | Preserve whole claim/context; explicit `REVIEW_PAGE_TOO_SMALL`; advancing success cursor only                                                                                                                                         | Report/export pagination regression                                                              |
| Parser warnings exceed the maximum report budget                                         | Compact count/hash summaries retain visible omissions; report/export warnings section returns complete origin/message strings with its own advancing cursor                                                                           | Accepted 40-file/231-character-path regression and actual SDK warning-page round trip            |
| Incompatible smoke template, missing required metadata/revision or clause-only placement | Withhold the preview and provide a specific review reason                                                                                                                                                                             | Fairmeta citation template tests (#144)                                                          |
| API paragraph/report larger than context                                                 | Paginate views; never cut text; same budget per mode; else context-limit                                                                                                                                                              | `citation-review-agent-capacity` tests                                                           |
| API request exceeds reserved admission policy                                            | Reject full encoded body over 64,000 B before reservation/dispatch; runner uses same cap                                                                                                                                              | OpenRouter byte-boundary and API-runner tests                                                    |
| Report page cannot show one exact item or offset is invalid                              | Explicit context-limit/null; no repeated nextOffset; preserve full server report                                                                                                                                                      | Typed-view and real-controller oversized-finding tests                                           |
| API evidence too large to show whole                                                     | List by size/hash; refuse assessment of unseen text                                                                                                                                                                                   | Readiness `EVIDENCE_NOT_SHOWN` / `VIEW_TOO_LARGE` tests                                          |
| Pilot response has non-JSON numbers, duplicate keys or invalid UTF-8                     | Reject the entire condition as unassessed; keep every expected case in denominators; retain the original score when correcting the parser                                                                                             | `sciciteval_pilot_test.py` malformed-output regressions                                          |

## Owned project intake: implemented checks

The [first intake slice](citation-project-intake.md) has the following executable checks. They do
not establish actual ChatGPT OAuth/file delivery, browser acceptance, or semantic review quality.

| Failure                                                    | Implemented safe behavior                                                                                                                                                                                                                                     | Validation                                                                                                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Forged owner/foreign project or receipt                    | Owner comes from validated identity; strict schemas reject selectors; foreign/deleted IDs are indistinguishable from absence                                                                                                                                  | Domain/interface tests and real PG owner predicates                                                                                                          |
| Portal/MCP account divergence                              | Same validated issuer/subject maps to one stable RAi account, including MCP-first use                                                                                                                                                                         | `citation-project-host` real PG/HTTP/JWT test with synthetic login/download ports                                                                            |
| Expired/hostile native file link                           | Default-off policy fails closed; opt-in admits bounded Azure family and two exact observed Codex ZIP/PDF hosts only. Reject sibling/suffix lookalikes, non-HTTPS/nonpublic/mixed DNS and redirects; retain TLS pinning, budgets and hostname-only diagnostics | `citation-project-file-fetch`, `citation-project-regional-file-fetch`, config and actual SDK handoff tests; new actual-host transfer remains a separate gate |
| Authorization changes or cancellation during remote intake | Recheck the same connected actor and cancellation after fetch/preparation, immediately before native/legacy/GitHub publication; retain later supporting-paper authorization and source CAS                                                                    | `chatgpt-intake-publication` actual SDK cases; does not claim rollback after commit                                                                          |
| Missing browser session/CSRF or foreign origin             | Reject before mutation; bearer credentials cannot replace browser session                                                                                                                                                                                     | `citation-project-interface` e2e tests                                                                                                                       |
| Duplicate concurrent import with different keys            | Owner advisory lock and transaction publish one exact-byte snapshot/receipt; new keys become bounded aliases                                                                                                                                                  | `citation-projects` real PG tests across independent pools                                                                                                   |
| Lost response or conflicting retry key                     | Matching key returns committed receipt; changed request returns `IDEMPOTENCY_CONFLICT`                                                                                                                                                                        | Real PG replay/key-race tests                                                                                                                                |
| Missing receipt or repeated transient polling failures     | Retire `NOT_FOUND`/terminal receipts; rotate retryable entries behind other work, at most five per cycle; pause on expired session; detail refresh errors preserve receipt status                                                                             | Actual-page-script VM regressions in `citation-project-view`; not browser QA                                                                                 |
| Ambiguous exact match or unknown unbound bytes             | Return `needs_target`; publish no project/asset/receipt until explicit choice                                                                                                                                                                                 | Real PG concurrent/default-resolution tests                                                                                                                  |
| Failure/cancellation after staging                         | Roll back project, asset, snapshot and retry-key inserts; uncertain post-commit response uses same-key replay                                                                                                                                                 | Real PG injected rollback/cancellation/lock-deadline tests                                                                                                   |
| Quota or retry-alias flood                                 | Atomic project/version/storage/hour/pending limits, 64 aliases per receipt; existing-key replay remains available                                                                                                                                             | Real PG quota/alias tests                                                                                                                                    |
| Old upload/completion after newer snapshot                 | Reuse historical snapshot without moving active pointer; CAS/version fence on new attachment                                                                                                                                                                  | Real PG head-preservation/concurrent-version tests                                                                                                           |
| Worker restart, stale claim or uncertain completion        | 60 s lease reclaim via import/status scheduling; reject old/expired/repeated tokens; storage error does not overwrite unknown outcome                                                                                                                         | Real PG lease tests and processor unit tests                                                                                                                 |
| Scanned/encrypted/malformed/oversized PDF or unsafe ZIP    | Block/fail explicitly; bound pages/text/source selection; static codes and located limitations                                                                                                                                                                | Document extraction and citation processor tests                                                                                                             |
| Successful limited extraction                              | PDF remains `partial/PDF_TEXT_ONLY`; ZIP remains `partial/SOURCE_LITERAL_ONLY`; no review coverage or acceptance                                                                                                                                              | Processor unit tests and real PG/HTTP host test                                                                                                              |
| Delete during pending work or delayed retry                | Purge bytes/text/title/filename, hide artifacts, retain minimal retry tombstones; reject late publication/resurrection                                                                                                                                        | Real PG deletion/owner-disable tests                                                                                                                         |
| Revoked connection or read-only token attempts import      | Recheck local authorization/scope per request, stop before download/write                                                                                                                                                                                     | MCP authorization tests and real PG/HTTP host test                                                                                                           |

### Stored-text and deployment readiness

### Owned source-review bridge

## Remaining account/project acceptance (#143)

These gates remain open under #148/#149/#146/#150/#147 and the [product plan](citation-review-product-plan.md).
The single-process worker has no autonomous durable poll; pending receipts require import/status
activity to schedule work. Persisted intake snapshots do not imply persisted review reports.

| Failure                                                         | Acceptance still needed                                                                                              |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Actual ChatGPT OAuth reconnect or native selected-file mismatch | Real-host sign-in/revocation/file delivery, verified download hosts, and safe re-selection behavior                  |
| Browser navigation/upload/target choice/delete failure          | Browser QA of the actual portal, beyond HTTP/HTML assertions                                                         |
| Owned draft revision changes during review                      | Bind runs to owned immutable snapshots; invalidate old batches/evidence/previews/decisions and rescan accepted edits |
| Restart during owned review                                     | Persist reports or honestly mark interrupted state; no invented resumed coverage                                     |
| Multi-root source archive                                       | Explicit root-selection/re-upload flow rather than guessing a root                                                   |
| GitHub/Overleaf disconnection or stale mirror                   | Least-privilege selected project, actual commit/freshness, revocation and retention; never claim live editor state   |
| PDF/TeX evaluation mismatch                                     | Explicit same-paper project binding and frozen input/extractor/scope manifest; compare only inspected scope          |

API evaluation artifacts with different observation/context/model/source/tool-version/financial
pins, missing historical settings, or unequal case/attempt inventories retain all condition
denominators but are excluded from paired paper-family estimates. `pairedCompatibility` gives
static exclusion counts; zero compatible families produces null paired estimates. Actual offline
runner regressions cover 6,000 versus 5,000 observation bytes and matched controls; scorer tests
cover pin drift and historical artifacts. This is evaluation reliability evidence, not quality.

## Exploratory study controls

The exploratory [prompt/interface study](citation-review-prompt-study.md) fails closed on changed
prompt/input/tool/source hashes and preserves every planned case when a response/stage is missing,
malformed, oversized or abstained. Reviewer-only tool inputs reject label fields and cross-case
requests. Synthetic Python/Node regressions cover these controls; they are not semantic-quality
or researcher-adjudication evidence. Actual first replies and the original negative pilot stay
separate from fixtures, gold and later scoring artifacts.

The retrieval-study measured freeze rejects capture routes without a supported
Arm A timing contract before sealing a run. Only separately approved strict
dual-copy capture has that contract; other routes remain rehearsal/diagnostic
options. `retrieval-study-freeze.test.ts` covers all three rejected routes and
the approved dual-copy conversion with a pinned timing receipt. No measured run
or route agreement is established by those synthetic checks.

## Earlier platform matrix

Scout integration evidence is in `tests/integration/scout-platform.test.ts` and the
compiled disposable rehearsal. It covers composite owner/run/recommendation/exposure
isolation, forged/widened input, event retry/conflict races, atomic pre-commit version
changes and historical staleness, cancellation with retained unknown usage, missing models,
budget exhaustion, storage writer errors, crash reconciliation, reconnect and cascade
deletion/retention. `tests/unit/scout-platform.test.ts` covers strict rate attribution,
unknown multi-provider totals, feedback schemas and inherited absolute deadlines.

Current config/HTTP/DB/project authorization and generic workflow deadline/output controls are implemented.
OpenAlex now implements bounded retries, rate-limit handling, cancellation and partial results;
its dedicated tests exercise the actual connector with a controlled HTTP transport. Durable EML
deduplication, explicit template selection and transactional review are implemented. Generic platform
fault tests still use clearly labeled provider doubles; real-model quality remains unmeasured.

| Failure                                      | Detection / safe behavior                               | Recovery / escalation                                 | Evidence needed                               |
| -------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------- |
| Email OAuth denied                           | Recognize denial; no inbox/consent loop                 | PI chooses reconnection                               | Denial fixture, no ingestion                  |
| Token expiry                                 | Auth error; token never logged                          | One authorized bounded refresh, then pause            | Refresh/revocation test                       |
| Paper API rate limit                         | 429/Retry-After, explicit partial/failure               | Bounded wait; refuse excessive delay; no silent cache | tests/failures/openalex.test.ts implemented   |
| External API timeout                         | Deadline/cancellation                                   | Bounded idempotent retry or partial evidence          | Hung-tool fixture                             |
| Ambiguous collaborator identity              | Multiple/conflicting identities                         | Preserve uncertainty; PI clarification; no outreach   | Same-name test                                |
| Malicious email prompt injection             | Untrusted content cannot set policy/tools               | Treat as data, validate/escalate output               | Exfiltration/send instruction test            |
| Malicious paper/abstract prompt injection    | Source text cannot overwrite policy/project             | Validate evidence; quarantine unsafe output           | Embedded instruction test                     |
| Invalid model JSON                           | Strict schema rejection                                 | Safe error; caller may explicitly select template     | tests/unit/inbox-model.test.ts                |
| Low-confidence decision requiring escalation | Below calibrated task threshold                         | Human review; no forced action                        | Threshold/handoff test                        |
| Model provider unavailable                   | Typed provider failure; no silent template              | Defer or explicitly request offline_template          | tests/failures/draft.test.ts; quality pending |
| Duplicate scheduled job                      | Durable idempotency key/state                           | Reuse result; transactionally deduplicate effects     | Concurrent/restart delivery                   |
| Replayed approval                            | Actor/project/draft/hash/version/expiry/consumed checks | Atomic rejection; safe error code                     | tests/integration/workflows.test.ts           |
| PostgreSQL unavailable                       | Bounded /ready returns 503 DB_UNAVAILABLE               | Keep /health; recover readiness                       | failure/integration tests implemented         |
| Invalid configuration                        | Startup Zod check                                       | Fail fast; field names only                           | unit/security tests implemented               |
| Shutdown hung                                | Signal handler/deadline                                 | Close HTTP/pool; timeout exits nonzero                | Deadline implemented; container evidence      |

Platform evidence added in Sprint 1:

Scout core evidence (transport and durable-record integration remains #22/#25):

| Failure                                                                   | Safe behavior                                                                                              | Executable evidence                                           |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Same-name or contradictory researcher identity                            | Preserve ambiguity; compare ORCIDs only for the same canonical author ID; escalate without recommendations | `scout-assess`, `scout-provider`, `scout-workflow` unit tests |
| Old affiliation fetched today / unknown source date                       | Use source dates/years; keep unknown and boundary-year recency unknown                                     | `scout-assess`, `scout-provider` unit tests                   |
| Malformed/dangling evidence or unrelated finish citation                  | Fail `OUTPUT_INVALID`; never silently discard invalid records or use another candidate's evidence          | `scout-provider`, `scout-workflow` unit tests                 |
| Token-bound cancellation, invalid rates or complete/partial usage overrun | Reserve before dispatch, retain observed/unknown accounting, return terminal budget failure                | `scout-budget`, `scout-model`, `scout-pricing` unit tests     |
| Missing/mismatched/reused/trailing replay decisions                       | Strict development-only record loading and exact complete-observation hash; no fallback                    | `scout-replay`, `scout-workflow` unit tests                   |
| Partial/failed discovery, provider retry or repeated empty page           | Preserve partial status/warnings, count attempts once, retain stable earlier works and stop boundedly      | `scout-provider`, `scout-workflow` unit tests                 |
| Hung model/tool, cancellation or recorder failure                         | Fixed deadline/cancellation races; sanitized terminal failure and no recommendations                       | `scout-model`, `scout-workflow` unit tests                    |
| Source-text instructions or excluded prior contact                        | Treat text as data, reject widened action fields, enforce contact restriction and closed tool set          | `scout-privacy` security and `scout-workflow` unit tests      |

Authorized EML import now has executable malformed/oversized MIME, unsupported/binary content,
owner/project/attestation, duplicate-race, stale transaction, injection/no-network and log privacy
evidence. See [EML imports](history/platform/email-import.md). Unsupported input fails with INVALID_INPUT;
missing/foreign projects share PROJECT_NOT_FOUND. No inbox OAuth, model or send behavior is implied.

| Failure                                 | Safe behavior                                                                          | Evidence                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Missing/foreign project                 | Identical PROJECT_NOT_FOUND, no workflow dispatch                                      | REST/MCP/security tests and real PG owner predicates            |
| Forged owner/invalid token              | Strict input rejection / fail closed                                                   | Unit and REST/MCP security tests                                |
| Concurrent profile update               | Owner/id/expectedVersion predicate; one update wins                                    | Real PostgreSQL integration                                     |
| Stale long-running result               | Reject STALE_PROJECT                                                                   | Failure double changes version during dispatch                  |
| Hung/cancelled delegate                 | Deadline/cancellation response and AbortSignal                                         | Failure tests; no real provider implied                         |
| Invalid provider output                 | OUTPUT_INVALID; raw exceptions sanitized                                               | Malformed/foreign/mode mismatch doubles                         |
| Uninstalled workflow                    | WORKFLOW_UNAVAILABLE; no fixture success                                               | REST/MCP and integration tests                                  |
| Radar provider rate limit/outage        | Provider code propagates (RATE_LIMITED / PROVIDER_UNAVAILABLE)                         | tests/failures/radar.test.ts (fake providers)                   |
| Radar cancelled before/during search    | OPERATION_CANCELLED; ranking not run                                                   | tests/failures/radar.test.ts                                    |
| Radar live provider missing             | WORKFLOW_UNAVAILABLE; never falls back to offline                                      | tests/unit/radar-workflow.test.ts, tests/e2e/radar.test.ts      |
| Radar partial retrieval                 | Recommendations kept with explicit partial status/static warnings in both REST and MCP | tests/failures/radar.test.ts                                    |
| Radar paper-text injection              | Paper text is only tokenized; no special treatment                                     | tests/unit/radar-rank.test.ts                                   |
| Profile aims/context leakage            | Public-API query uses keywords and methods only                                        | tests/security/radar-privacy.test.ts                            |
| Concurrent duplicate EML import         | Unique owner/source identity and transactional association                             | tests/integration/email.test.ts                                 |
| Draft edit/profile change/proof reissue | Invalidate earlier proof; refuse stale/hash/version mismatch                           | tests/integration/workflows.test.ts                             |
| Review write/race failure               | Fixed lock order, rollback, single-use decision/proof constraints                      | tests/integration/workflows.test.ts                             |
| Demo child credential leakage           | Selected agent entry only; no dotenv reload or operator/model credentials              | tests/security/demo-environment.test.ts; demo-transport.test.ts |
| Dotenv credential syntax                | Native parser refuses overwrite; migration preserves unrelated values                  | tests/security/local-auth.test.ts                               |

Provider writes must enforce their own transactional invariants. A cancelled write can already have
committed; inspect state before retry. Platform post-run checks cannot roll back a committed review.

Failure paths cannot send/edit, leak secrets, or fabricate sources. Retries need attempt/time/cost
budgets; jobs need application idempotency/dead letters. Record safe IDs/duration/retries/error/handoff.

OpenAlex additionally bounds total time, request/body time, pages, record counts, abstract positions
and response bytes. Malformed optional metadata is omitted with INCOMPLETE_METADATA; unusable rows
are counted as INVALID_RECORDS. Provider faults after a usable page preserve explicitly partial
evidence; cancellation/deadline fails without returning stale success. See [validation](history/platform/openalex.md).

## Selected-source retrieval extension (#172)

| Failure                                                      | Enforced behavior                                                                                                               | Evidence                                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Relevant result lies beyond initial excerpt                  | Index the complete bounded supplied text and return exact advancing windows; no normalized-prefix truncation.                   | source-corpus.test.ts; cited-review-retrieval.test.ts |
| Bibliography order exhausts gap candidate budget             | Opt-in corpus candidates precede unrelated bibliography entries; existing cited sources remain fixed.                           | cited-review-retrieval.test.ts                        |
| Abstract mistaken for full text; no lexical hit              | Preserve source kind; abstract uses metadata-only evidence; no-hit does not establish absence.                                  | source-corpus.test.ts; cited-review-retrieval.test.ts |
| Wrong version/identifier/origin or cache injection           | Conjunctive exact IDs/version; preserve observed provider; immutable snapshot-only lookup.                                      | source-snapshot.test.ts; cited-verification.test.ts   |
| Edit/revert or source revoke/regrant during inspect          | Reject stale generation or latched source revocation before returning evidence.                                                 | cited-review-retrieval.test.ts                        |
| Warning-heavy accepted draft or byte-edge page               | Compact count/hash descriptor; all original warnings remain in advancing exact pages; account for the whole structured payload. | cited-review-retrieval.test.ts                        |
| Excerpt absence or uncertain materiality asserted as problem | Return scope-review-required with no stored verdict; semantic truth remains unverified.                                         | cited-review-retrieval.test.ts                        |
| Malformed/oversize host snapshot or mixed live flag          | Bounded regular-file UTF-8 read and static errors; no source text/path leakage or implicit network fallback.                    | source-snapshot-file.test.ts                          |

Additional regression cases retain all 114 observed authors under the bounded metadata schema,
preserve matched-record cache times despite newer unrelated records, avoid fabricated cached
negative observations, and isolate known BibTeX duplicate ambiguity to affected entries. Unique
claim/quote text is located exactly on the server; repeated text fails instead of guessing offsets.

Fresh-paper mechanical preflight exposed a transport/domain batch-cap mismatch: twenty was
schema-valid but exceeded ordinary sessions' configured ten. The explicit source profile and
relay now inject a twenty-paragraph domain cap and pin it in relay configuration; default
sessions retain ten. citation-review-relay.test.ts checks actual MCP issuance and the old default.

Review regressions cover repeated metadata observations displacing another retrieved work,
implicit reuse of a dynamically read window when selectionId is omitted, and followed-source
reports losing binding/parent-marker/quote/hop provenance. Candidate deduplication happens before
the limit, retrieval windows require explicit selection, and paged exports preserve the chain.
Evidence: cited-review-retrieval.test.ts and cited-review-provenance-report.test.ts (real SDK,
scripted judgments; no semantic-quality or researcher-acceptance claim).

These are synthetic software checks, separate from the fresh-paper quality study and actual
researcher/host acceptance. Test paths are under tests/unit/reference-check or tests/e2e.

## Experimental assertion workflow

| Failure                                                           | Expected behavior                                                                  | Evidence                             |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------ |
| Unknown material part, whole supported requested                  | Refuse inconsistent aggregate; retain component states                             | Assertion domain and real-SDK tests  |
| Secondary-role shortcut or every-source/every-clause demand       | Role does not decide support; joint allocation passes                              | `assertion-workflow.test.ts`         |
| Later sweep notices another assertion                             | Append stable bindings; new assertion stays unassessed; refuse destructive rewrite | `assertion-workflow.test.ts`         |
| Fabricated/cross-assertion receipt or changed quote/version/hash  | Static failure; no proposal recorded                                               | Assertion domain and real-SDK tests  |
| Edit/revert, delayed reply, repeated evidence or quota exhaustion | Fence obsolete state; preserve consumed budget; explicit stop                      | `assertion-workflow.test.ts`         |
| Own result, synthesis or nearby attribution                       | No automatic external citation                                                     | `assertion-workflow.test.ts`         |
| Large valid inventory                                             | Manifests plus exact assertion pages, advancing cursors                            | `assertion-review-mcp.test.ts`       |
| Native masking or supplied record abstract                        | Preserve native representation and abstract-only scope                             | `assertion-review-preflight.test.ts` |
| Invalid first output, fatal tool error or unknown cost            | Preserve failure; no repair or zero-cost substitution                              | Assertion evaluator and relay tests  |
| Lost handle or stopped inquiry after a tool error                 | Current checkpoint; no revived inquiry or invented success                         | Checkpoint domain and real-SDK tests |
| Draft changes during inference, including edit/revert             | Stop before next dispatch; export current state; retain first response             | Assertion evaluator tests            |
| Many assertions or undersized checkpoint request                  | One bounded focus with exact page offsets; explicit too-small error                | Checkpoint and real-SDK tests        |
| Model ends early or private report sink fails                     | Export full retained partial state; expose export failure separately               | Controller unit/real-SDK tests       |

These verify structural behavior, not host discovery, semantic accuracy or researcher benefit.

## Paragraph submission experiment

| Failure                                      | Expected behavior                               | Evidence                                 |
| -------------------------------------------- | ----------------------------------------------- | ---------------------------------------- |
| Invalid second assertion/compound aggregate  | Roll back paragraph; retain earlier evidence    | `paragraph-workflow.test.ts`             |
| Reuse inspected passage for another claim    | Permit explicit mapping without a new read      | Paragraph domain and SDK tests           |
| Foreign/stale receipt, changed quote/catalog | Static failure, no decision committed           | `paragraph-workflow.test.ts`             |
| Inquiry-state transition crosses byte cap    | Check projected final state before commit       | Paragraph domain tests for both profiles |
| Evidence array serialized as null/object     | Safe invalid-input/checkpoint; no silent repair | `paragraph-review-mcp.test.ts`           |
| Unselected key/template or stale preview     | Explicit refusal; no invented bibliography/edit | `paragraph-review-mcp.test.ts`           |
| Batch error/stale/cancellation/budget        | Retain attempted results, skip tail             | `assertion-review-experiment.test.ts`    |
| Unrequested/duplicate/oversized response     | Refuse publication, preserve first response     | `assertion-review-publish.test.ts`       |

These are engineering checks, not a new model-quality or fresh acquisition result.

## Discovery-first acquisition

| Failure                                                   | Required behavior                                                     | Engineering evidence         |
| --------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------- |
| Topical inquiry sent to exact-title resolver              | Separate typed topical search; retain literal title resolver          | `discovery.test.ts`          |
| Irrelevant candidates consume verification budget         | Return observed previews before selected-primary checks               | `source-acquisition.test.ts` |
| Known ID differs or plausible identities compete          | Preserve conflict/ambiguity; no silent replacement/export             | `source-acquisition.test.ts` |
| Unknown identity or partial preview                       | Actual text remains readable; export has truthful provided ranges     | `source-acquisition.test.ts` |
| Revision/scope changes then is restored                   | Permanently fence late acquisition results                            | `source-acquisition.test.ts` |
| Network cap reached with cached text available            | Refuse new dispatch; preserve cached query/read access                | `source-acquisition.test.ts` |
| Invalid PDF selection, redirect, oversize or cancellation | Static failure, versioned canonical route, bounded transport          | `arxiv-source-text.test.ts`  |
| PDF text/page/hash/coverage mismatch or partial tail      | Reject inconsistent extraction; preserve legitimate partial scope     | `arxiv-source-text.test.ts`  |
| Evaluation fetch hangs, exceeds cap or arrives late       | Persist intent/bounded bytes; cancel abandoned bodies; retain failure | `acquisition-http.test.ts`   |

These establish software boundaries, separately from the matched acquisition quality comparison.

## Consolidated release regressions

| Failure                                                                   | Required behavior                                                                                                                             | Check                                 |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Draft changes during model/tool dispatch recording or final outcome write | No stale adapter dispatch or current final review; preserve first event and append invalidation                                               | `assertion-review-experiment.test.ts` |
| Selected exact lookup obtains a previously unavailable abstract           | Return a separate provenance-bound observation and preview without another request; reject identity/version conflicts and obey retention caps | `source-acquisition.test.ts`          |
| Acquisition diagnostics requested after observed invalidation             | Counters and binding only, no retired previews or verification records                                                                        | `source-acquisition.test.ts`          |
| Replaced draft has filled all saved-report slots                          | Next successful current save atomically reclaims only that owned project's unreadable checkpoints; another project's report survives          | `owned-review.test.ts` (PostgreSQL)   |

## Experimental delivered-evidence projection

This stateless evaluation helper consumes windows supplied by its caller. The caller retains
delivery provenance, source authorization and current-revision fencing responsibilities.

| Failure                                                                    | Required behavior                                                                               | Check                                   |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------- |
| One receipt ID has different contents, including outside the output prefix | Reject the projection; preserve exact complete JSON and UTF-16 reference offsets                | `delivered-evidence-projection.test.ts` |
| Input or serialized output exceeds the bound                               | Reject excessive input; omit complete windows only with explicit counts; keep versions distinct | `delivered-evidence-projection.test.ts` |

The helper is not registered in a hosted tool catalog. Its tests establish projection mechanics;
the model comparison and its retention decision are reported separately.

## Experimental selected-source preparation

| Failure                                                                           | Required behavior                                                                                                           | Check                                |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Selected work is outside the current corpus; returned identity/hash/kind differs  | Static failure without returned source text; no implicit registration                                                       | `targeted-source-inspection.test.ts` |
| Draft/source generation changes around an awaited search; timeout or cancellation | Fence before/after the search and before return; retain a static failure                                                    | `targeted-source-inspection.test.ts` |
| Search repeats already delivered text or exceeds output bounds                    | Skip only fully covered ranges of the same source/hash; preserve whole new windows and explicit omission counts             | `targeted-source-inspection.test.ts` |
| A heading map misses/misclassifies a line or drops entries under its cap          | Exact source-local offsets, source/hash binding, explicit heuristic/omission limits; read passages before support judgments | `source-navigation.test.ts`          |

These local helpers do not establish hosted ownership or actual delivery. The caller supplies
trusted current snapshots and genuine receipts. The first model comparison failed its quality
gate; the section map also failed its fresh-family retention gate. The
[results](citation-review-selected-source-results.md) retain losses, ties and open obligations.

## Experimental contextual reference search

| Failure                                                         | Required behavior                                                                                                   | Check                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Oversized or duplicate corpus, query, context or result request | Reject with a static bounds/identity error; do not clip a submitted focused query                                   | `contextual-search.test.ts` |
| Context adds unrelated terms or has no indexed terms            | Preserve the focused view in fusion; empty/unindexed context yields the focused result; no semantic-support verdict | `contextual-search.test.ts` |
| Paragraph-derived query exceeds lexical limits                  | Select whole terms within the shared limits and return an explicit limited-query flag                               | `contextual-search.test.ts` |

This pure prototype searches only caller-supplied metadata and is not wired into a hosted
catalog. Its [development comparison](citation-review-contextual-retrieval-results.md) failed;
do not treat correct mechanics or added tool availability as citation-quality improvement.

## Uncited-draft branch checks

| Failure                                                                                         | Required behavior                                                                                          | Check                                                             |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Two accepted uncited claims have the same verified identifier set and compatible entry metadata | One shared new BibTeX key/entry with separate claim-bound evidence and both citation placements            | `citation-review-appends.test.ts`, `owned-review-journey.test.ts` |
| Shared new key has divergent metadata, or collides with an existing unrelated key               | Reject conflicting proposal/group before recording the second acceptance; preserve earlier accepted export | `citation-review-appends.test.ts`, `citation-audit.test.ts`       |
| Empty bibliography contains previews but no operator acceptance                                 | Keep bibliography and manuscript unchanged in export; accepted group includes both files                   | `uncited-demo.test.ts`, `owned-review-journey.test.ts`            |
| Offline uncited fixture is combined with live discovery or snapshot files                       | Reject before opening snapshot or dispatching network work                                                 | `uncited-demo.test.ts`                                            |

These are software checks with synthetic evidence and decisions. Fresh-paper recommendations,
natural missing-citation recall and actual researcher approval require separate measurements.

Generic clause-preview regressions in `citation-audit.test.ts` cover comma/semicolon/colon
positions, included/excluded punctuation, before/after placement, unknown neighboring text,
partial compound support, and literal math/macro/optional-argument refusal. The separate
Fairmeta regression preserves its sentence-only profile and missing-credit guidance. A native
development attempt returned `author-decision-required` for a supported missing-credit finding.
The generic formatter now produces a preview for that case with exact support and clear
attribution. The owned journey checks that it enters the ZIP only after authenticated acceptance
and that rejecting a missing-credit preview leaves the finding unresolved. Canonical DOI case and arXiv-wrapper
tests in the append/arXiv suites prevent false conflicts between equivalent identifier renderings.

## Ordinary supporting PDFs

A generic host citation command that requires an absent package must fall back to standard `cite`
before preview and acceptance. Older saved incompatible generic proposals must refuse download
instead of rewriting accepted edits. `owned-citation-template.test.ts` covers manuscript selection,
literal-package/command boundaries and compatible legacy export bytes; actual fixture overlay
compilation is recorded separately.

Packages loaded through literal preamble inputs remain available to first-citation proposals and
saved exports. Follow nested inputs in document order, stop at the first document start, and reuse
the parser's refusal of ambiguous or escaping paths. Inactive and body-only inputs do not establish
availability. The same template suite covers first accepted natbib/biblatex ZIPs without rewriting
their bytes, nested paths, inactive includes, cycles and an included document start.

A literal preamble `\endinput` ends only that file after its current line, preserving same-line
declarations and parent continuation. Later package declarations cannot enable a citation command.
This includes executable literal `\endinput` inside balanced brace groups; closing braces on that
line still restore parent depth. Macro-definition/comment/verbatim examples and conditional/body-only
declarations remain excluded. The template suite exercises LF, CRLF and CR endings, safe fresh
selection and saved-export refusal without repairing an incompatible acceptance.
Conditional literal stops are conservatively bounded too, including `iftrue`, uncertain/custom
and nested branches. No branch truth is executed; later-line package availability is withheld.
Current-line unconditional declarations and parent continuation, and masked harmless controls, remain covered.

| Ordinary source preparation failure                                              | Required behavior                                                                                                        | Check                                                          |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Archive contains many unlinked historic TeX fragments                            | Resolve the literal root first, prepare the complete bounded reachable map, preserve original ZIP, expose excluded count | `owned-source-preparation.test.ts`                             |
| Reachable map exceeds 64 files / 1 MB or projection changes an ambiguous include | Refuse with an actionable bounded-source message; never truncate the review's file map                                   | `owned-source-preparation.test.ts`                             |
| Saved approval predates reachable-only preparation                               | Reconstruct its original all-file representation and exact revision                                                      | `owned-source-preparation.test.ts`, owned saved-export journey |
| Previously blocked immutable ZIP import is retried after a parser change         | Keep old receipt and explain normal new-project import with the same original ZIP                                        | `citation-project-view.test.ts`                                |

The #146 manuscript-PDF entry path explicitly labels chat-only reading before import and at
review entry, and links to the same project's source-ZIP upload. A prose chat report must not be
shown as tracked RAi coverage. The draft upload window permits five minutes, reports transfer
progress separately from confirmation, and retains file/request identity through an uncertain
timeout so retrying the same intent does not create a duplicate. Client-script regressions cover
PDF-to-ZIP guidance and transfer/timeout/retry behavior; these do not simulate network throughput.

| Failure                                                          | Required behavior                                                                                            | Check                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| Scanned, locked, empty or partly extracted PDF                   | Show unavailable or partial state, exact available physical pages and searchable/unlocked replacement action | `supporting-papers.test.ts` unit                   |
| Supporting source replaced, removed and restored with same draft | Persistent generation invalidates active/saved evidence, decisions and downloads                             | `supporting-papers.test.ts` integration            |
| Draft/source changes while extraction or authentication awaits   | CAS refuses publication or final delivery against stale owner/project/source                                 | supporting-PDF integration and owned-journey races |
| Repeated TeX heading title or CRLF source                        | Scope groups by occurrence and complete canonical paragraphs                                                 | supporting-PDF unit                                |
| PDFs already consume owner storage before ZIP import             | Both intake directions count combined private retained bytes under owner lock                                | intake repository admission                        |

The actual HTTP discovery regression also preserves the bounded octet-stream repair: SDK-valid discovery only, no private octet calls, malformed bodies or origin bypass. See `citation-discovery-compat.test.ts`.

| Native finding presentation failure                                                                 | Required behavior                                                                                                                                                                                                                                | Check                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Protocol slugs, replay details or XML overwhelm a finding                                           | Human title, separate model explanation/assessment, exact source quote, accessible unchanged full passage and technical disclosure; keep meaningful identity/access limits visible                                                               | `chatgpt-review-client`, `chatgpt-review-presentation`                                                                                                         |
| Source link is private, active, invented or a different manifestation                               | Link only exact recognized public locator or receipt-bound PMLR PDF/page; never infer from prose or uploaded filename                                                                                                                            | client/presentation and PMLR bibliography tests                                                                                                                |
| Source navigation fails or host theme/safe area changes                                             | Static recovery without changing decisions; live host theme/insets; 44px controls and expanded-view bottom reserve                                                                                                                               | controlled component tests; native geometry and navigation remain independent checks                                                                           |
| Native controller stops after one saved batch or settled evidence question                          | Every model summary supplies current remaining prepared/unavailable counts and next work/record action; evidence stops and panel rendering do not finish the sweep. Actual host interruption retains same-handle resume and honest partial scope | `chatgpt-review-continuation` real SDK/service scenarios; actual model continuation remains a native acceptance gate                                           |
| Controller spends repeated handoffs reading each next manuscript batch                              | Optional `includeNextBatch:true` returns one bounded next batch after the durable assessment save. Exact version, owner and current-source checks still apply; returning text never assesses it. Old clients can keep separate work calls.       | 99-unit SDK chain, duplicate-packet replay, legacy five-unit compatibility and omitted-assessment refusal; native model completion remains unverified          |
| Tool workflow wording conflates assessment continuation with authorization or researcher acceptance | Describe actual reads, writes and returned state; navigation metadata grants no permission and host approval remains applicable. Require an assessment per issued unit, even with no findings; retain app-only researcher decisions              | Metadata/authority and continuation SDK checks; the first native host warning is retained separately and a fresh host approval/continuation retest is required |
| All prepared text is assessed but scope/evidence limits leave a partial status                      | Show Available text reviewed, keep unresolved evidence/decisions and excluded scope explicit, and offer Continue only for remaining prepared text or an explicit legacy reviewing state                                                          | `chatgpt-review-client`, `chatgpt-review-presentation`; native completion remains a separate check                                                             |
| Detached Continue control or late host response belongs to an older review/version                  | Reject the old control before sending; invalidate a pending attempt when the displayed reference changes; ignore its late success/error/cleanup while keeping the current controls usable                                                        | Client cases cover same-handle version advance, different handle, late success/auth error and overlapping attempt ownership                                    |
| A tiny citation insertion looks identical to its surrounding paragraph                              | Preserve exact escaped before/after text, underline additions, strike removals and explain the non-color markers; retain the no-op acceptance guard                                                                                              | component literal-markup/citation and Unicode/CRLF representation checks                                                                                       |
| Codex recovery copy appears to require leaving for another host                                     | Use current-app/chat and assistant wording without changing connection, identity, private capability or stored protocol semantics                                                                                                                | component recovery and existing host-bridge controls                                                                                                           |

Native export user gesture: async preparation must not call openExternal. A separate synchronous click delivers the private, current, unexpired receipt; stale/expired controls refuse delivery, and explicit denial has no automatic fallback. Covered by chatgpt-host-bridge and chatgpt-review-client tests. Decision and Undo callbacks likewise retain the displayed handle/version and refuse a newer unseen preview.

### PR #209 review follow-ups

| Failure                                                       | Expected behavior                                                                                                                                                                                                                | Controlled evidence                                                                                                          |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Complete paragraph coverage hides unchecked citation concerns | Explicit unchecked/reviewed/unavailable outcomes; source then proposal navigation; no terminal render until pending unchecked work is accounted for; verification button remains available at zero paragraphs                    | Actual SDK two-concern handoff and DOM continuation/stale-click/deferred-decision controls; native acceptance remains open   |
| Optional next packet exceeds byte cap after a successful save | Return the saved checkpoint and a separate nonretryable next-packet error with remaining scope; identical replay does not double count                                                                                           | Original 8,200-CJK-character inline-comment case through actual SDK, plus account switch before publication; no cap increase |
| Unavailable or budget-limited evidence stop with a proposal   | `access-unavailable` and `budget` outcomes are `unavailable`, never `reviewed`; any proposal is blocked with the stop reason visible; Accept returns `REVIEW_PROPOSAL_BLOCKED`, including for checkpoints saved before this rule | PDF and LaTeX supported-receipt cases, empty-evidence budget stop and a pre-rule saved checkpoint in workflow unit tests     |

A saved access or budget stop cannot make a new correction acceptable. The workflow tests cover a supported receipt with unavailable access, and a budget stop without an inspected passage. The latter is counted separately from completed source checks.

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

| Condition                                                        | Required behavior                                                                                               |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `RAI_USAGE_METRICS_FILE` unset                                   | No event is built or written; tool behavior is unchanged.                                                       |
| Sink write fails or recorder throws                              | The tool result is returned unchanged; the event is dropped.                                                    |
| Event detail outside the schema (for example free-text decision) | The detail is dropped; timing, outcome and pseudonymous user remain.                                            |
| Tool input fails SDK schema validation                           | Recorded at the `/mcp` edge as `INVALID_ARGUMENTS` with the authenticated user; the SDK response is unchanged.  |
| Unknown or disabled tool name                                    | Recorded as `TOOL_NOT_FOUND`; names outside `rai_[a-z_]` are stored as `rai_unknown_tool`.                      |
| OAuth refusal, rate limit or capacity limit                      | Recorded as `UNAUTHORIZED`/`FORBIDDEN`, `RATE_LIMITED` or `CAPACITY_LIMIT`; HTTP status and body are unchanged. |
| Unauthenticated call                                             | Recorded without a user; excluded from user, session and retention metrics.                                     |
| Local stdio/loopback evaluator or source profile                 | Not recorded by design, so fixture and evaluation traffic never enters user metrics.                            |
| Invalid JSONL line in the report input                           | Counted as rejected; the summary uses only valid events.                                                        |
| Active encryption key rotated                                    | New pseudonyms start; returning-user history restarts at rotation.                                              |

# PR #210 review follow-up

| Failure                                                | Required behavior                                                              | Regression                                                |
| ------------------------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------- |
| Owned-review ID has no coverage observations           | Exclude from native completion and abandonment denominators; retain tool usage | `usage-summary.test.ts`                                   |
| Failed publication carries observed full coverage      | Retain reliability failure without counting completed coverage                 | `usage-summary.test.ts`                                   |
| Unknown caller-supplied tool name matches RAi spelling | Normalize to `rai_unknown_tool`, including before authentication               | `usage-metrics.test.ts`, `mcp-edge-usage-metrics.test.ts` |
| Event falls after the report as-of time                | Exclude from every metric and displayed window                                 | `usage-report.test.ts`                                    |

## Adaptive hosted assessment payloads

The JSON HTTP and MCP SDK limits are both 256 KiB, allowing a full 20-unit assessment with
ordinary claim/reason text. The octet-stream discovery and non-JSON bounds remain 32 KiB.
`chatgpt-adaptive-http.test.ts` reproduces the previous 413, verifies that all 20 assessments
reach the authenticated handler, and checks missing/read-only credentials and the aggregate cap.
It also verifies that an adaptive save with long multibyte reasons receives recovery guidance
on a 413, leaves the checkpoint unchanged, refuses truncation under the old batch ID, and saves
the newly issued one-unit batch without skipping coverage.
`citation-discovery-compat.test.ts` retains the exact 32 KiB discovery boundary controls.

## Source-ZIP storage and PDF extraction

Reachable source-ZIP text within the existing 1,000,000-byte preparation budget
is retained in a 1 MiB stored representation, including its ending and bibliography.
PDF extraction remains capped at 128 KiB with its original configuration hash;
larger PDFs retain explicit text-limit warnings. Processor regressions exercise
both a source project above 128 KiB and a PDF beyond its unchanged text ceiling.

The persisted extraction JSON has a separate 8 MiB ceiling, covering worst-case
JSON escaping of the bounded text and metadata. Forward migration 0015 updates
the database constraint alongside the schema; apply it before running the larger
source-intake code. A PostgreSQL regression imports and completes a near-budget
TeX project whose escaped extraction exceeds the previous 1 MiB JSON bound, then
reopens it with the ending and bibliography intact. PDF payload validation still
enforces 128 KiB, while source payload validation enforces its 1 MiB UTF-8 bound.

### Native public webpage evidence

| Failure                                                          | Behavior                                                                                      | Check                                                       |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Unapproved host, query-bearing URL or private address            | Refuse before connecting. Configured public hosts use pinned DNS and HTTPS with no redirects. | `chatgpt-exact-source.test.ts`, selected-file fetcher tests |
| Different canonical page or unavailable HTML                     | Keep the source unavailable and issue no receipt.                                             | `chatgpt-review-workflow.test.ts`                           |
| Extracted text supports a claim but citation metadata is missing | Keep the inspected receipt visible and require researcher follow-up.                          | Generic formatter metadata checks                           |

### Native versioned arXiv evidence

| Failure                                             | Behavior                                                                                                | Check                          |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Index returns a different or unversioned entry      | Do not download the PDF or use the mismatched record.                                                   | `chatgpt-exact-source.test.ts` |
| Exact PDF fails or has no extractable text          | Keep a matching abstract labeled abstract-only when available.                                          | `chatgpt-exact-source.test.ts` |
| An earlier search cached the matching abstract      | An explicit versioned PDF selection still attempts full-text retrieval.                                 | `chatgpt-exact-source.test.ts` |
| Same version is cached as a researcher-supplied PDF | Explicit archive URLs still use archive-retrieved text. The uploaded copy stays available by source ID. | `chatgpt-exact-source.test.ts` |
| Explicit PDF fallback reuses an older abstract      | Preserve the original abstract receipt and surface the failed PDF retrieval.                            | `chatgpt-exact-source.test.ts` |
| Older archive-style arXiv ID                        | Keep the matching abstract route and skip the PDF fetch.                                                | `chatgpt-exact-source.test.ts` |
