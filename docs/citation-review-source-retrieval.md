# Bounded source retrieval and cited-claim review

For #172, stacked on Amir's #155. This is an explicit local development extension, not an
authenticated hosted ChatGPT integration or a demonstrated quality improvement.

The unchanged default server exposes eight review tools. A trusted operator can additionally
load a selected source snapshot:

    pnpm review:mcp --source-snapshot=/absolute/selected-sources.json --citation-command=cite

The source-snapshot flag conflicts with live metadata and fixture modes. It reads one bounded
UTF-8 JSON file before startup; model tools cannot supply its path, add sources, fetch URLs or
change access permissions. The optional citation command selects the generic LaTeX template,
not a certified venue style. The existing loopback panel remains local; its existing gap view
does not yet render the new cited-pair report.

## Source snapshot and retrieval

The format is `rai-source-snapshot@1`, with `documents` and actual recorded metadata `records`.
Each document has an opaque sourceId, canonical DOI or exact versioned arXiv work ID, access
basis, exact text and optional page/section/reference mappings. Set kind to source-text or
abstract; the default is source-text. Never label an abstract as full text. Access basis is a
trusted host assertion, not inferred permission or researcher acceptance.

Keep metadata's original provider, source URL and retrieval timestamp. The snapshot registry
is replay of those observations, not a new live index check. It preserves explicit versions,
rejects conflicting identifiers, and does not let a model populate a cache. Matching a selected
text to its named publication remains the supplying host's responsibility.

Limits: 20 supplied text units, 120 KB per unit, 1 MB aggregate text, 64 KB corpus metadata,
20 local reference mappings per unit, 1,000 indexed windows, 200 recorded metadata rows/256 KB,
and 50 corpus-linked candidates. The CLI file limit is 4 MB, including JSON encoding. Oversize
inputs are refused; neither a source tail nor a reference list is silently discarded.

BM25 is rehomed from Jad's #163 implementation at f650c358d311e9e9077f0529523ccabbfa376b26.
It searches overlapping exact windows across the complete supplied text, with at most five hits.
Queries are bounded to 300 characters/32 tokens. A complete serialized window fits 8 KB and
includes its kind, exact UTF-16 offsets, original UTF-8 text hash and rebased local references.
Read cursors advance through unchanged text without splitting a Unicode scalar. These are
supplied text units; storage/indexing does not certify paper completeness or that a model read them.

The opt-in gap evidence port prioritizes retrieved, metadata-backed candidates before unrelated
bibliography order consumes the five-candidate budget. It retains ordinary source identity
checks. No model or network discovery is added. An abstract may rank a candidate but never becomes
a SelectedPassage: inspected evidence still comes from the actual metadata abstract and retains
abstract-only scope. Search silence is not contradiction, nonexistence or fabrication.
Metadata observations for one candidate work are deduplicated by the existing canonical
candidate key before the five-candidate limit, so repeated providers do not displace another
retrieved work.

Metadata preserves up to 1,000 complete author names per record within the aggregate byte budget.
An unrelated newer record cannot refresh an older cached observation. Missing registry entries
do not become cached upstream absence observations.

A successfully parsed duplicate bibliography key or duplicate-field entry remains ambiguous.
It does not block distinct, unaffected keys. Missing/malformed/unknown bibliography structure
still fails closed, and the complete warning list remains visible; this does not certify the
whole bibliography as clean.

The source-snapshot CLI and study relay explicitly configure the domain batch cap to twenty
paragraphs. Requests remain bounded by their actual serialized byte limit. Ordinary sessions
retain the existing ten-paragraph cap. The relay records its resolved cap in the hashed run
configuration; accepting twenty in a transport schema alone does not configure the domain.

## Five additional MCP tools

Every call uses the current sessionId/revision. The extension is `rai-cited-source-review@1`.

| Tool                               | Purpose                                                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| rai_review_cited_context           | Page existing citation occurrences and exact paragraph contexts, independently of gap findings.                                                     |
| rai_review_source_text             | Catalog, search or read only the host-selected corpus. Full-text windows issue session/generation-bound selection IDs; abstract hits have null IDs. |
| rai_review_inspect_cited           | Inspect a bound claim/citation using an issued selection, or explicitly follow a quoted local secondary-source reference.                           |
| rai_review_record_cited_assessment | Validate exact quotes and explicit grounds/scope/materiality before retaining a host proposal.                                                      |
| rai_review_cited_report            | Page pair summaries or complete parser warnings, with separate coverage and source provenance.                                                      |

Use the returned occurrence and exact claim span, then an issued selectionId. Omitting the
selection permits only the queue's metadata/abstract fallback. A wrong work/version, foreign
selection, stale draft or changed source scope cannot substitute another source silently.
For cited inspection, claim may instead be {text} when that exact text occurs once in the
occurrence's paragraph. Cited assessment quotes can likewise be {text} when unique in the
server-held claim/inspected text. The server computes UTF-16 offsets without normalization.
Ambiguous/missing text is refused; explicit validated spans remain available. This removes
model arithmetic without changing the source, choosing the claim or judging its meaning.
Reading/searching a window does not implicitly select it for an inspection: each dynamically
admitted window requires its explicit selectionId. Omission retains the metadata/abstract-only
fallback. The pure queue's constructor-supplied host selections retain their original default
behavior; dynamic additions do not change that initial selection set or its ambiguity count.
At most 200 selected windows/1 MB of retained excerpt text are admitted per queue; repeated
identical selections reuse their receipt. Original-source follow-up retains Amir's local-marker,
validated-parent, cycle and two-hop checks. A synthesis citation is not automatically replaced.

Grounds are supporting-text, conflicting-text, absence-from-inspected-text or insufficient-context.
The host separately declares claimScope and materiality. Absence/insufficient-context must use
not-enough-evidence; a partial/unsupported problem proposal requires substantive materiality.
An inconsistent request returns scope-review-required with recorded:false. It is not silently
converted to another verdict. These gates check declared structure and provenance; a model can
still misjudge support or materiality. Evaluate its final prose as well as recorded proposals.

Cited context/report pages account for the complete structured payload. Large warning arrays
are represented by their count and ordered hash. Fetch cited_report section warnings to recover
every original string and index; section pairs pages proposals. Both sections have advancing
cursors and explicit terminal pages. Export both sections and match their source/revision/hash
bindings. No warning, decisive quote or unsupported paragraph is silently truncated.
Pair rows include bindingId and a followUp field: null for direct inspection, otherwise the
parent evidence ID, exact marker/offset, exact parent quote and hop. Offsets remain relative
to the actual inspected parent text; combine them with its saved source window receipt when
locating the original supplied text. A followed primary source must not appear as a direct
manuscript citation, and multiple excerpt rows do not create additional counted bindings.

## Lifetime and trust

A draft edit/revert invalidates old generations even when content hashes return to an earlier
value. The cited extension checks generation and its supplied source binding before and after
async work. An observed source-grant change permanently fences that workspace generation,
including pending replies after a regrant. Start a fresh review to use the new grant.

The CLI source snapshot and gap evidence port are independently frozen for that local process.
Revoking a separate cited-source factory does not claim to revoke that legacy port. A hosted
composition must bind both to the same authenticated source/access lifecycle before publication;
this extension supplies no account ownership, durable reports, remote UI or live grant service.

External source text, reference markers and metadata remain inert data. Only the trusted host
supplies source role/access; neither a quote nor a role proves primary authorship. Model tools
cannot record human approval, accept/apply edits or claim physical researcher presence.
Paragraph coverage, cited-pair inspection, semantic assessment and researcher decisions have
separate denominators. An uninspected citation remains unchecked, even after a complete gap sweep.

## Validation and study

Focused synthetic tests exercise late-document retrieval, candidate-budget priority, separate
claims sharing one source, abstract scope, exact spans, no-hit, injection-shaped text, work/version
bounds, source revocation, edit/revert, warning reconstruction and byte-edge pagination.
They establish software behavior, not semantic effectiveness.

The [fresh-paper protocol](citation-review-retrieval-study.md) separately freezes raw-file generic,
generic MCP and RAi MCP runs. The operator relays actual SDK calls; this is not native hosted
ChatGPT tool execution. Report first responses, incomplete coverage and unresolved claims. No
superiority or researcher-time result follows from these engineering checks.
