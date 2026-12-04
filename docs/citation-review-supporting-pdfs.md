# Supporting PDFs and manuscript section review

The signed-in citation-review page accepts ordinary permitted supporting-paper PDFs. Upload the
original LaTeX/BibTeX project ZIP, open **Citation review**, add PDFs, choose a heading or displayed
paragraph, and copy the generated request into a new ChatGPT conversation with RAi enabled. The
researcher authors no source JSON and calculates no offsets. The portal provides **Open ChatGPT**
and same-account/reconnection instructions. Portal sign-in does not establish a working ChatGPT
connection. Keep the evidence and decisions attached to your manuscript, then apply only changes
you approve. No comparative accuracy, efficiency or researcher-satisfaction claim is established.

The manuscript itself must be the LaTeX/BibTeX source ZIP for tracked findings, evidence,
accept/reject and accepted source export. A manuscript PDF provides reading-only guidance in
ChatGPT; prose findings in that chat do not create RAi review records. Import and review entry
label this distinction and link back to upload the source ZIP to the same project. Supporting-paper
PDFs are added separately within the source project's review page.

The browser permits up to five minutes for draft transfer and confirmation, displays transfer
progress, and distinguishes sending the file from receiving a successful intake receipt. A timeout
retains the selected file and upload identity so retrying the same intent can reuse a committed
upload. A timeout is never displayed as successful intake or extraction.

## Bounded input and identity

Choose an existing linked bibliography entry with a DOI or exact versioned arXiv identifier, or
supply title, authors, year and identifier. Syntax and consistency with a supplied record do not
attest PDF identity. The portal labels identity as supplied; evidence retains
`supplied-snapshot-metadata` qualifications. New records have `researcher-supplied` origin. No
identifier is invented from a filename. Title-only identity and unversioned arXiv text are outside
this bounded corpus. Supply authors/year for a formatter to propose a new BibTeX entry.

Limits are ten active papers, ten MiB per PDF and twenty page-text units across the current corpus.
Each PDF is bounded to 40,000 extracted characters (and the extractor byte ceiling); truncation is partial.
An optional technical bundle consumes the same twenty-unit budget. The deterministic parser uses
no OCR, inference, URL fetch or institutional credentials. Text order, figures and formulas need
checking. Available physical pages and exact extracted text are visible before review. Empty,
scanned, encrypted and invalid files retain unavailable outcomes with replacement actions. Page
or text limits and missing-text pages remain partial; recovering some text is never called complete.

## Storage and authority

Migration `0013_supporting_papers` adds `citation_projects.source_generation` and owned
`citation_supporting_papers`, with a narrow runtime CRUD grant. Original manuscript ZIP and
TeX/BibTeX bytes, offsets and draft snapshot stay unchanged. Each PDF stores original bytes,
SHA-256, supplied identity, upload time and `rai-pdf-projection@1`: extractor/config/version,
raw/text hashes, physical-page coverage, UTF-16 scope, page-text hashes, warnings and limits.
The server constructs `rai-source-snapshot@1` internally. Raw PDFs never enter model results.

Add/replace/remove take the existing owner lock and compare project version, current manuscript
snapshot and evidence generation. Each successful mutation increments persistent generation and
project version. Replacement creates a new asset identity. Removal clears withdrawn PDF bytes;
retired receipt metadata is bounded and reclaimed on admission. Restoring identical bytes creates
fresh authority. ZIP and PDF admission share the owner storage budget. Extraction allows one
worker per owner and four globally per service process. HTTP reauthenticates before publishing
extracted sources and before returning data, and checks the current source after final authentication.

Deleting the project purges every active and retired supporting-paper row in the same
transaction as manuscript content and checkpoint deletion. This removes extracted page
text, supplied bibliography identity and filenames as well as original PDF bytes. The
deleted project record continues to reject late uploads and retries; supporting-paper
content is not needed as a deletion tombstone.

Active entries, model operations, evidence, decisions, checkpoints, saved reads and active/saved
ZIP delivery compare generation as well as current snapshot/hashes. Older checkpoints mean
generation zero. Source mutation invalidates outputs even with an identical manuscript or restored
PDF. The optional `sourceGeneration` on `rai_project_review_open` rejects stale copied requests;
the portal supplies it. The twenty-tool profile remains, with normal-PDF descriptions.

## Review and delivery

Heading choices group by exact heading occurrence. Scope is derived from reachable original TeX,
preserving CRLF and complete paragraphs within the existing two-hundred-line bound. Advanced
original-line selection remains available. The existing portal connects claim, reason, exact
passage, paper/page/upload version, limits, proposal and separate signed-in accept/reject decisions.
Background refresh preserves unchanged evidence panels. Accepted-only ZIPs contain changed
TeX/BibTeX copies at their original relative paths; overlay them on a copy of the original project.
Saved reports/exports use the journal. Restarted engines require a fresh review. Rejected and
unresolved proposals never become accepted changes.

## Checks and limits

The server permits up to five minutes to receive a request body, matching the portal's bounded
upload/confirmation window. Headers retain a 30-second deadline. Existing route body-byte caps,
rate limits, stored-byte quotas and post-upload extraction/authorization deadlines still apply.
This removes a separate 30-second receive cap; it does not establish the cause of a user's earlier
client-side `UPLOAD_TIMEOUT` or guarantee a specific network throughput.

Owned generic citation templates use the configured command only when literal reachable citation
use or a top-level preamble package declaration makes it available. Literal preamble inputs are
followed in document order using the source parser's path and ambiguity rules. Inspection stops at
the first document start, including one reached through an input; inactive, grouped, dynamic and
body-only includes do not establish package availability. A literal `\endinput` ends an included
preamble after its current line for LF, CRLF and CR sources; later package declarations are ignored
while processing resumes in the parent file. The templates otherwise use standard
`\cite` and report the chosen template before preview/acceptance. Explicit venue templates remain
explicit. Saved compatible previews retain their exact bytes; an older incompatible generic
acceptance is refused, with a fresh review required instead of silently rewriting its approved edit.

Ordinary Overleaf exports may include historical, unlinked source fragments. The source-ZIP v2
preparer resolves one literal manuscript root before bounding the complete reachable TeX/BibTeX
map to 64 files and 1 MB including paths. It preserves original file bytes and the uploaded archive;
unlinked counts and unavailable scope remain visible. Multiple roots require an unambiguous export,
and a projection cannot silently resolve an ambiguous include. The intake text excerpt may truncate
at its existing limit while review re-reads the exact full reachable source map. Earlier immutable
receipts keep their original representation and saved approvals. A stored blocked import can be
retried using the original ZIP and the visible **Create a new project** destination.

Unit tests in `supporting-papers.test.ts` cover physical-page receipts, empty/encrypted/partial
outcomes, identity validation and repeated-heading CRLF selection. Its integration test uses real
PostgreSQL, extraction, source bridge and journal for exact original ZIP bytes, ownership, source-only
replacement/removal/restore, stale opens/saved reports and a concurrent mutation race. Existing
owned-journey suites exercise separate decisions and accepted ZIPs. Exact release-candidate and
independent ordinary-input portal receipts are recorded separately. Scripted or AI operator actions
establish software mechanics. Researcher semantic acceptance and effective native account/tool
connection remain separate gates.

## Native engineering retest — December 4

The [sanitized actual-account receipt](evidence/citation-native-self-service-20261204.json)
records ordinary ZIP/PDF intake, heading selection, native source inspection, separate signed-in
decisions, actual accepted TeX/BibTeX downloads and compilation without repairs. Active, saved
and reopened ZIPs matched exactly. Replacement, removal and identical restoration kept earlier
approvals retired; a scanned PDF remained unavailable until replaced with searchable text.

The accepted export followed a plain-language authorship clarification. The first uncoached
response is retained separately, and one saved download needed a retry. These are AI-tester
engineering observations on synthetic inputs, not genuine researcher acceptance or a measured
quality, reliability or efficiency improvement. Private evidence remains outside Git.

That receipt is pinned to deployed `fb6c8ce`. The subsequent included-preamble compatibility fix
has separate automated regression coverage, including exact saved ZIP bytes for a first `citep`,
`parencite` or `autocite` acceptance. The native journey has not been repeated on that later fix.
