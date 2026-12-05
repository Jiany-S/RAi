# Shared ChatGPT review backend

`rai-review.html` is rendered by the pure `renderReviewReport` template. The same saved
panel produces identical HTML, without inference, I/O, scripts, remote fonts or other assets.
Its summary separates coverage, concerns, ready corrections and follow-up decisions. A local
index, readable locations, evidence scope/identity labels and explicit original/recommendation
blocks replace raw metadata in the main reading path. Exact locator/qualification details stay
available separately. Long passages remain complete, scroll on screen and expand for print.
All finding states and actual source-only edits are retained; no-op and blocked proposals are
not described as ready corrections. Every manuscript/source string is escaped, and source
links use the existing public-source URL fence. The service still checks current authority
before preparing the report and again before returning its bytes.

The panel separates **Ready corrections** (a proposal with `canAccept` and a real,
format-appropriate edit) from **Needs review** (all other concerns). It does not infer
verification or editability from the assistant's explanation or issue kind. The summary
counts pending corrections separately from concerns and text-inspection coverage. Group
counts describe the loaded findings; when another page exists, the correction count is
explicitly limited to this page. Decision filters apply within the selected group.
When no pending decisions remain, unresolved concerns still appear as needing follow-up.

Editable findings offer **Accept change**, **Reject change**, and **Needs follow-up**.
Other concerns offer **Dismiss** and **Needs follow-up**, retaining any blocked-edit reason
and evidence limits. These use the existing `accept`, `reject`, and `unresolved` actions;
no new persisted state or model approval path is introduced.

After a decision is confirmed saved, the panel selects the next pending finding in the
current view, wrapping once to earlier pending findings. Saved-state filters navigate their
remaining matching findings instead. An explicit end-of-view message appears when none
remain; the final saved item stays readable in the All decision filter. This is not review
completion or resolution of follow-up concerns.
Undo stays on its finding. Failed/uncertain saves do not advance; an authoritative recovery
read may confirm the save and then advance once. A manual selection or filter change while
saving cancels automatic navigation. Keyboard focus moves to the next finding's heading
only when it was on the submitted decision or its recovery control.

`createChatReviewService` prepares native PDF page-text units or existing reachable LaTeX
paragraphs, then uses the same assessment, evidence-receipt, proposal, decision and export state.
It invokes no model. ChatGPT supplies semantic proposals; exact quote validation is not an
independent proof of their correctness. The short controller instruction follows the course's
plan/act/observe/check loop, selective structured state and bounded stopping rules.

## Ports and authority

- `snapshots` is the existing owner/current-head citation-project repository.
- Production uses `createPostgresChatReviewStore(database.pool)`. The memory store is an explicit
  development/test dependency and establishes no production durability.
- Optional `evidence` is a trusted text-retrieval port. `createPublicChatEvidence` performs bounded
  Crossref/arXiv metadata and selected public text retrieval only when explicitly composed. Search terms are
  model-supplied; no draft is silently submitted and no paid inference is added.
- Optional `provenance` returns a repository and actual fetched commit for this owned snapshot.
  Missing provenance does not acquire a GitHub attestation.

Public title discovery checks Crossref and arXiv independently, rechecks at most three candidates
from each, then interleaves at most three returned abstracts. An arXiv candidate is rechecked by
its observed source-URL revision even when it has a DOI; a changed, missing or different requested
revision is refused. Provider pacing, per-search dispatch ceilings and caller cancellation remain
authoritative. Title discovery retrieves abstracts. An explicitly selected versioned arXiv HTTPS PDF
URL with a numeric identifier can retrieve page receipts after index verification.
Older archive-style identifiers keep the abstract route. The same selection falls back
to an identified abstract when the PDF cannot be inspected.

Model operations are `open`, `work`, `record`, `source`, `propose` and `panel`. `decide` and
`export` require the integration's separate authenticated app capability. Service possession
alone is a trusted-host capability, not authentication or proof that a physical human clicked.
User approval cannot be supplied through assessment/proposal data.

Exact arXiv selection requires matching work identifiers and agreement among every supplied
version marker in the record's arXiv ID, observed source URL and optional separate version.
A pinned query still requires that version in the observed URL; missing record markers are not
inferred or rewritten. Provider admission and exact cached-source selection share this check.
Unversioned queries still require a fresh lookup, and accepted index text remains abstract-only.

Every operation rechecks the owner, active snapshot, original/extraction hashes and monotonic
supporting-source generation. PostgreSQL mutations atomically recheck these under owner/project
locks and compare the stored review version. An accepted click is reported only after confirmed
storage. Decision retry keys bind the exact action and expected version. Undo returns a finding
to pending; it does not mutate the source or silently revise its evidence.

Migration `0014_chatgpt_reviews` adds an isolated private review table, leaving legacy checkpoints
unchanged. Its soft-delete trigger purges stored manuscript excerpts, sources and decisions when
the project is deleted. Runtime grants are narrow table CRUD. Readiness requires 15 migrations.
Apply this only through the established reviewed migration-owner rollout.

## Native representations and exports

PDF text never enters the TeX parser. Each finding retains its original physical page, exact
extracted excerpt and receipt. PDF.js spaces and other extracted text remain exact. Missing pages,
reading order, images, formulas and unverified citation-to-bibliography linkage stay explicit.
PDF mode exports a readable HTML review/accepted-change report; it does not rewrite the PDF.

LaTeX preparation reuses the existing parser. Supported additions reuse the existing citation
formatter and compatible manuscript command. Arbitrary prose replacements and replacement of
existing citations require separate validated previews and are currently blocked. A rejected
candidate leaves its concern unresolved. The optional source overlay contains changed TeX/Bib
files. The full corrected project retains every safe original file and binary asset at its original
path, replacing only accepted source edits. It never executes archive content.

Issued TeX passages and bounded contiguous context are slices of the original source, including
original comments and line endings. Parser-masked text stays internal for claim eligibility and
does not appear as an exact quotation. Uploaded supporting text maps directly to its owning
paper/page identity, with version, original hash and upload time; a shared DOI or filename cannot
select another upload's metadata. Ambiguous identity records in a technical bundle are refused.
Preparation `rai-chat-preparation@2` invalidates earlier app states that lack this provenance
contract and requires a fresh review. Legacy owned-review checkpoint formats are unchanged.

## Bounds and recovery

The state retains at most 1,000 prepared units, 200 findings, 60 distinct inspected windows and
80 source-read actions. A proposal has at most one revision after its first attempt. Work batches
contain at most five units and 24,000 UTF-8 bytes. Empty assessments still account explicitly for
each issued unit; an unassessed unit cannot disappear from coverage. Repeating a consumed batch
requires the same assessment digest. Source quote selection must match one exact occurrence.

Every model-visible review summary derives a traversal checkpoint from current saved state.
`progress.prepared` is the exact number of prepared units (optional only for older panel payloads).
The checkpoint distinguishes remaining prepared text from unavailable text and names the next
work/record action. Saving, rendering or settling one evidence question is not review completion;
an exhausted evidence budget leaves ordinary text traversal available. After an actual host-turn
limit or explicit stop, the same durable handle resumes the next unassessed batch without reimport.
An exact zero-remaining prepared checkpoint ends the available text sweep; `batch:null` confirms
it. A completed operation may request one panel render, while completed renders/reads are terminal
with finish guidance. Renders with remaining prepared text still point to work; unknown legacy
counts prove no completion.
These deterministic checkpoints and controller instructions cannot force ChatGPT to continue a
turn; actual-host completion and interruption behavior require separate native acceptance.

The review window labels exact assessed/prepared equality as **Available text reviewed**, while
retaining unresolved evidence questions, researcher decisions and scope limits. Its progress bar
uses the exact available count and discloses known unprepared units separately. A partial status
alone does not offer Continue: exact remaining prepared text or a legacy explicit reviewing state
is required. Each Continue control captures the displayed handle and version, then rechecks both
and current coverage before sending a chat request. A new reference releases that pending UI
operation; an older request's late success/error cannot replace the new review's feedback or clear
a newer pending request. Missing legacy prepared counts do not establish completion.

Original/Suggested comparisons keep exact text in escaped DOM nodes and mark one bounded changed
range with semantic additions/removals, underline/strikethrough and a visible text legend. The
proposal, source edits and no-op acceptance guard remain unchanged. Visible recovery and assistant
labels are host-neutral; stored protocol markers and source identity/access semantics are not
rewritten. Styling retains the existing host light/dark tokens and introduces no dependency.

Tool descriptions disclose each operation's reads, writes and outputs. Traversal navigation is
information about saved state, not permission to act: normal host tool authorization, user scope,
cancellation and limits still apply. Saving a machine assessment is distinct from the authenticated
researcher's Accept/Reject decision. An empty findings list is valid for an assessed unit; an empty
assessment batch does not account for issued text. The native host's approval outcome remains a
separate acceptance check; wording tests cannot establish that a host will approve a call.

Saved state is bounded below 3.8 MB, with at most 20 reviews per project and 64 MiB per owner.
Original PDF/ZIP bytes stay in owned asset storage rather than being copied into review state.
Full-project archive reads retain the existing 10 MiB input, 500-entry, 16 MiB expansion and 100x
ratio boundaries. Traversal, aliases, file/directory conflicts, symlinks, VCS metadata and private
environment files are refused. Benign ignored dot files are preserved as archive data.

The focused tests cover native PDF extraction, actual supplied supporting-PDF projections,
source and quote binding, explicit unit coverage, persisted/idempotent decisions, undo, stale and
foreign access, persistence failure, concurrent CAS, full binary-preserving source export and
malicious archives. The PostgreSQL integration applies the real migrations and checks restart
through an independent service instance, current-generation fences and deletion purge. Synthetic
semantic judgments and these tests do not establish native ChatGPT or researcher acceptance.

### Evidence completion and optional next-batch failure

A complete manuscript sweep can still have unchecked pending citation concerns.
Traversal remains `verify-evidence` until their evidence outcomes are saved, with
source/proposal guidance and a source-check continuation control at zero remaining
paragraphs. Unavailable and reviewed outcomes remain distinct from source support
and human acceptance. Existing user dismissals and deferrals stay effective.

A successful assessment save followed by an oversized next packet returns the saved
checkpoint and `nextBatchError`, not an ambiguous failed write. The unchanged byte
cap, idempotency and final authorization/source/version guards still apply.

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
