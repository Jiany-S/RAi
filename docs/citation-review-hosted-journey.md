# Authenticated citation-review journey

Implementation profile: `owned-source-review@3`, under #150 and dependent on release #174.
Local fixtures establish engineering behavior. Actual-account sign-in, native-file transfer,
deployment and the first ChatGPT comparison must be recorded separately before claiming acceptance.

The [researcher section development revision](citation-review-researcher-section.md) adds
an explicit TeX line range and an authenticated ZIP of accepted source copies on a separate
branch. The instructions below describe the original v3 journey.

## Large drafts and saved progress

The hosted source-ZIP review prepares up to 1,000 parsed paragraphs, increased from 500.
This is a paragraph limit, not a citation count. File, source-byte and per-batch limits still
apply. The standalone review core retains its 500-paragraph default unless explicitly configured.
`paragraphTraversal` distinguishes prepared, reachable, pending and unavailable paragraphs;
`nextAction` identifies the remaining batch work. Reaching the end of one report page does not
finish the paragraph sweep. A lost pending batch can be requested again on the same review and
revision with the published batch limits.

With a configured journal, each accepted nonempty paragraph assessment attempts a bounded
checkpoint. A storage failure leaves the accepted batch in memory and reports unsaved progress;
the next batch or an explicit save can retry without replaying the assessment. Monotonic save
ordering prevents an older delayed write from replacing newer coverage. PostgreSQL lock and
statement budgets bound checkpoint work separately from the five-second acknowledgment wait.
These changes preserve progress, but do not restore an active engine after restart, force the
model to finish its review, or establish citation correctness.

Staging checks on November 29: the host advertised 15 tools, accepted a labelled synthetic source
ZIP through the authenticated portal and reused its exact duplicate. A fresh ChatGPT conversation
listed/retrieved that same owned project. A real SDK connected over HTTPS and listed all 15 tools.
These establish intake/transport behavior, not a complete actual-client review.

The legacy ChatGPT plugin retains its historical catalog. A later refresh on the researcher
development branch returned HTTP 415 with the mapped media class `octet`. The request body format
is unknown. A scoped [transport compatibility candidate](api-contracts.md#owned-citation-project-intake)
admits only proven MCP discovery messages from octet-stream. Native refresh still needs a retest.
The fresh **RAi Citation Review** connection authenticated against the existing
tenant/client after adding the exact callback `https://chatgpt.com/connector_platform_oauth_redirect`;
the legacy callback and redirect protection were preserved. Its first native run opened a review
but then expired: the API issued five-minute access tokens without refresh. With explicit operator
authorization, the existing client now permits rotating refresh tokens with a one-hour maximum and
15-minute idle lifetime; access tokens remain five minutes. Dashboard reloads verified the settings
and a fresh consent/reconnection succeeded. No client secret, MFA factor, issuer or model key changed.

The actual-account retry assessed all four parser units (three prose paragraphs and a command
block), recorded one attribution-placement proposal, inspected five candidates and saved/exported
an unresolved report. It correctly refused a citation preview when the intended source was marked
ambiguous. A fresh public diagnostic reproduced the cause: the exact 2015 arXiv v1 record was
being vetoed by an unlinked 2016 conference title-search result, and vice versa. The follow-up fix
preserves exact identifier/version evidence and discloses unlinked alternatives; real conflicts
carrying a requested identifier still block verification. Regression fixtures cover both directions,
same-identifier contradictions, version conflicts and unavailable exact evidence. Keep the failed
native attempts separate from subsequent retests and quality comparisons; #150 records live progress.

Native attachment import returned `FILE_HOST_DENIED`; the identical owned portal ZIP was reused
without creating a duplicate. Download hosts remain empty until an actual native host is verified.
Full native-file acceptance, genuine researcher decisions and the scientific comparison remain open.

## Researcher workflow

1. Sign in at the RAi project hub and upload a selected LaTeX/BibTeX source ZIP. Exact duplicate
   uploads reuse the existing project/version; changed files need the explicit existing destination.
2. Open **Citation review**, copy its review prompt into a fresh ChatGPT conversation with RAi
   enabled, or import an authorized native ChatGPT file when the actual file host is configured.
3. ChatGPT uses bounded paragraph batches, then evidence inspection and support proposals. The
   authenticated page updates coverage and findings; it shows exact claims, nearby text, inspected
   passages, identity/scope limitations, proposed edits and separate researcher decisions.
4. Accept or reject through the signed-in RAi browser page. Model tools cannot invoke this route.
   Accepting records a proposal; it does not modify the original source. A rejected source leaves
   the citation gap unresolved. The downloaded JSON includes the proposed `.tex` and `.bib` text
   under `proposedSources`, keyed by the original source paths.
5. Save the report. Restart/expiry requires a fresh active run, while saved reports and decisions
   survive in PostgreSQL. Changed/deleted drafts invalidate old suggestions. A failed save leaves
   the active guidance downloadable and clearly **unsaved**. **Save review** retries a temporary
   storage failure. If saving succeeds and the following refresh fails, the page retains the save
   confirmation and offers **Refresh results** to update the display.
   Checkpoints `rai-owned-review-checkpoint@2` retain the owned source descriptor, full parser/intake/
   review warning records and owned scope limitations. Active downloads retain those warnings too.
   Legacy `@1` saved reports are labelled as missing source scope and require a fresh review for
   interpreting coverage; they are not silently upgraded with invented extraction evidence.

PDF intake and bounded page-text reading remain available. This source-review profile does not
convert PDF text into fictitious TeX locations or certify whole-draft PDF citation review (#146).
Existing-citation verification and authorized private full-text/source chains remain #144's
separate integration; public abstract inspection is not that capability.

To run the source-ZIP integration against disposable PostgreSQL, use
`pnpm exec vitest run --project integration tests/integration/owned-review-journey.test.ts`.
The fixture drives the portal and JWT-authenticated MCP over local HTTP. It checks that the
exported TeX citation has a matching BibTeX entry, an insufficient-evidence claim stays unresolved,
the signed-in decision survives restart, and an updated draft rejects the old approval.

## Tools and authorization

The host has six project/profile tools and nine review tools:

| Tool suffix after `rai_project_review_`   | Role                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| `open`, `next_batch`, `record_assessment` | Owned current source snapshot and explicit paragraph coverage                  |
| `inspect_evidence`                        | Explicitly configured evidence adapter; no hidden model call                   |
| `record_evidence_assessment`              | Host semantic proposal with validated exact quotes                             |
| `preview_citation`                        | Supported proposal and configured generic template; no acceptance              |
| `report`, `export`                        | Paginated findings/evidence/previews/decisions/warnings with advancing cursors |
| `save`                                    | Persist current report, including only already-recorded operator decisions     |

Quote objects may contain `{text}`: RAi locates a unique exact match in the claim/inspected text.
Repeated or absent text is rejected; explicit UTF-16 offsets can disambiguate a repeated quote and
still undergo the core quote check. Quote matching does not prove semantic correctness.

Every model call authenticates its scope; every owned operation checks owner/current source before
and after asynchronous work. New browser review routes inherit the portal's exact-origin,
browser-session and CSRF checks, and reauthenticate before serializing private results. Bearer
credentials cannot act as browser approval. The authenticated actor is server-derived, not a
model-authored boolean; browser authentication does not prove physical human presence.

The browser page is `/projects/:projectId/review`. Its API is under
`/api/citation-projects/:projectId/reviews`: GET lists active/saved runs; POST `view`, `warnings`,
`decision`, `save`, `download` uses strict revision-bound bodies; GET `saved/:reviewId` retrieves
only a still-current owned checkpoint. Neither HTTP nor MCP offers automatic source application.
Finding rows expose an evidence count/hash; POST `evidence` pages sources for one exact claim
independently of the finding. Serialized evidence omits only exact duplicate abstract/passage text
with an explicit `abstractSource`/`textSource: inspectedText` reference. No inspected text is truncated.

## Configuration and migration

The host makes no public-index calls by default. Set `RAI_REVIEW_PUBLIC_METADATA=true` explicitly
to enable existing Crossref/arXiv metadata and available abstracts. The process dispatch ceiling
is `RAI_REVIEW_PUBLIC_REQUESTS` (default 100, maximum 250); it includes retries. The native
review tool can read explicitly selected PMLR originals, exact versioned arXiv PDFs with numeric identifiers,
or public HTML from exact configured hosts. `RAI_REVIEW_PUBLIC_WEB_HOSTS` defaults to `openai.com`,
`developers.openai.com` and `developer.mozilla.org`. Set it to a JSON list of exact hostnames to replace that list,
or to `[]` to disable public HTML retrieval. No implicit searches or model calls are added. The selected adapter remains
replaceable by #144's owner/grant-aware source port.

With the public adapter enabled, authorized discovery can use `{searchTerms, discoveryOnly: true}`
as the `inspect_evidence` input. This returns unverified leads the model can compare before using
`{candidateId}` to verify one returned ID for the current claim. Inspect the verified candidate's
actual text before judging support. Both steps use the same source-request budget.

Set `RAI_CITATION_COMMAND=cite|citep|parencite|autocite` only after confirming the draft command.
It enables an operator-selected generic template, not APA/IEEE/ACM venue certification. Keep native
download hosts empty until verified through the actual ChatGPT file handoff.

Migration `0012_citation_review_checkpoints` adds a private bounded report journal; earlier applied
migrations remain unchanged. `pnpm projects:migrate` now uses the citation migration entry point,
without loading the historical local-token configuration. The compiled operator command is
`node dist/citation-projects/migrate.js --grant-runtime`, with a migration-owner `DATABASE_URL` and
the existing restricted `RAI_RUNTIME_LOGIN`. It applies narrow grants, never creates credentials.
Both native and browser-only intake readiness require all 16 migrations (0000 through 0015), including
the expanded extraction JSON bound, and CRUD on the required identity/intake/journal
and supporting-paper tables. [Ordinary PDF intake](citation-review-supporting-pdfs.md) requires
`0013_supporting_papers` and the corresponding narrow runtime grant. The journal allows at most 20 saved runs per project, 1 MiB per record and 10 MB per owner.
Project deletion removes saved private reports in the same deletion transaction.

Deployments can run `node dist/citation-projects/migrate.js --check-only` under the restricted
web login. It fails for pending migrations or mismatched SQL history. Apply pending migrations
with the separate migration owner before deploying; never give the web login migration privileges.

## Starting the practical comparison

The review page offers a competent ordinary-GPT prompt and a RAi prompt for the same objective.
Use identical original input files in two new conversations, the same visible model/settings,
and separate enabled/disabled RAi conditions. Retain first outputs and failures. File processing,
available tools/sources and compute may differ; report those confounds. Do not infer superiority
from the synthetic journey, quote checks, a working connection or paragraph counters. Jad's #145
owns the separately frozen controlled comparison; its old eight-tool adapter is not this profile.

Primary host documentation checked November 29:
[connection/refresh testing](https://developers.openai.com/plugins/deploy/connect-chatgpt),
[native file schema](https://developers.openai.com/plugins/reference).

## Clean-checkout reproduction

An independent reviewer ran the command in the README on a clean LF checkout of `be01902`,
with Node 24.13.0, pnpm 10.32.1 and disposable PostgreSQL 17 via Docker Desktop. The integration
test passed over actual local HTTP and the MCP SDK. It used fixture OIDC, document and evidence
inputs and a scripted host judgment.

The portal and MCP resolved the same owner. The signed-in operator accepted the supported
proposal, and the exported copy contained one citation with a matching parsed BibTeX entry.
The second finding remained unresolved. The saved decision was still present after the service
restarted. Uploading a replacement draft caused the original decision to return HTTP 409
`OWNED_REVIEW_STALE`. The fresh revision started with zero assessed paragraphs and zero approvals.
Six separate panel checks passed, including rejection after the draft was edited and restored.
The same reviewer also launched the documented offline CLI and exercised the actual loopback HTTP
interface. The seeded citation was approved and exported, promotion created a fresh in-memory
revision, and the earlier approval returned HTTP 409 `STALE_REVISION`.
