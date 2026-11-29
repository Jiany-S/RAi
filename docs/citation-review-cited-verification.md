# Existing citation verification

The host-driven foundation can inspect evidence for a proposed gap. This slice
provides a separate transport-independent queue for existing LaTeX citations.
A researcher can ask ChatGPT to check a citation even when the paragraph review
did not report a gap.

1. The trusted host creates one queue per draft generation with
   `createCitedVerification`. It supplies an opaque review ID, the draft, the
   configured resolver/cache, and optional authorized page or section text.
   It replaces the queue when the draft changes, even after a revert.
2. `list` returns paginated occurrence IDs from the literal locator. `context`
   returns one bounded paragraph. The host selects an exact UTF-16 claim span
   inside the occurrence's paragraph. A single citation can have more than one
   bound claim. Custom/unlocated citations and absent paragraph context remain
   limitations of literal coverage.
3. `inspect` resolves just the unique bibliography entry for the occurrence.
   It never searches from draft text or tries another bibliography candidate.
   The resolution cache can reuse a source observation across occurrences.
   Each pair has separate evidence and its own host judgment.
4. `recordAssessment` validates a host-reported label and exact claim/evidence
   quotes against the prepared record already held by the queue. It cannot
   record approval, preview edits, or modify either source. A label is a semantic
   proposal and the quote checks only establish literal provenance. The first
   validated judgment for a prepared pair is retained. Another assessment of
   that pair returns `assessment-already-recorded` and leaves it unchanged.

Authorized evidence can include a selected text span from a supplied page or
section. The receipt records the canonical DOI or exact versioned arXiv ID,
opaque source label, host-reported access basis, SHA-256 of the supplied text
unit, page/section and selected offsets. Support quotes are relative to the
inspected excerpt. Add its start offset to locate the quote in that text unit.
The host is responsible for permission and supplying the correct extraction.
The queue never opens a URL, reads a file, extracts a PDF, or runs a model.

The host can supply several excerpts with the same work identifier. The queue
requires a selection ID from its own `listSelections` when that work has
multiple excerpts, so the host can bind claims to different pages. An
explicit ID must match the resolved cited work and any pinned revision. An
unavailable selection returns an explicit failure. Inspection of another
excerpt creates a separate evidence record while the occurrence and claim
coverage count the same binding once. Follow-up requests also accept an
explicit selection for the mapped source.

When selected text is absent, verified metadata may carry an abstract. An
abstract is explicitly labeled as such. A source with no text remains
`not-assessed`, and an unresolved or ambiguous identity cannot proceed to
semantic assessment. A missing bibliography key remains a located occurrence
with unavailable evidence. None of these paths implies contradiction or
fabrication.

For a pinned arXiv citation, an arXiv-issued DataCite DOI can corroborate the work
alias when it exactly corresponds to the arXiv record's base ID. The resolver
must still return the cited revision, and text for a selected passage must use
that exact versioned arXiv ID. Arbitrary or mismatched DOIs remain unresolved.
[arXiv's DOI documentation](https://github.com/arXiv/arxiv-docs/blob/develop/source/help/prep.md#doi)
explains the alias. The public v7 record for [Attention Is All You Need](https://arxiv.org/abs/1706.03762v7)
lists its work-level DataCite DOI. The bounded arXiv API probe returned the version
and abstract with an empty DOI field, while Crossref returned no record for that
DataCite DOI. These are identity/access observations without a support judgment.

Coverage reports located, queued, attempted, inspected, and unavailable
occurrences separately from bound and assessed claim pairs. Unchecked counts
only queued citations with usable paragraph context and no inspection attempt.
Queued citations without context stay visible with a null paragraph ID and
their own count. Occurrences beyond the queue limit are counted as unqueued.
These counts do not modify gap review coverage or certify that the host
identified every claim associated with an occurrence.

## Original-source follow-up

A trusted host can supply the role of a selected passage and map its local
reference markers to bibliography entries. A follow-up for original
contribution requires a full-text passage marked as a secondary report and a
validated host assessment of supported or partially supported. The selected
marker must be mapped unambiguously inside a validated quote or immediately
after it. RAi records the parent evidence ID, marker, excerpt offset and
quote. It then resolves only the mapped candidate and prepares separate
evidence for the same manuscript claim.

For example, when a secondary report states a result and cites [7], the
host can request inspection of [7]. If its text is unavailable, the follow-up
stays unassessed. If its text is available, the host judges that evidence
separately. The secondary source's assessment and the draft remain unchanged.
Synthesis passages do not trigger this route. A path is limited to two hops
and rejects cycles through known publication identities. Follow-up counts
are separate from the draft's direct citation coverage.

## Verification

```sh
pnpm exec vitest run --project unit tests/unit/reference-check/cited-{verification,attribution}.test.ts
```

The fixture uses no network calls or inference. It checks two claims citing
the same paper with opposed scripted verdicts, exact excerpt provenance, a
cached identity lookup, abstract-only and unavailable text, a wrong arXiv
version, stale or mismatched anchors, claim-local attribution, synthesis
retention, cycles, and the hop limit.

The default eight-tool host surface and its gap UI do not expose this queue.
The opt-in local [source retrieval extension](citation-review-source-retrieval.md)
adds five tools for bounded cited context, source search/read, inspection, assessment and
paged reports. Its model proposals remain separate from researcher acceptance and remote ownership.
Coordinate the issued pair records and coverage with #143 and #145 before hosted integration. Source
PDF extraction, permitted open full-text retrieval, evaluated paper access,
and one venue template still require their own evidence. The existing generic formatter makes no venue-compliance claim.

Constructor-supplied selections remain the standalone queue's implicit defaults. Later retrieval
admissions require an explicit selectionId; omitting it cannot reuse an admitted window. The MCP
extension starts without constructor selections, so omission retains metadata/abstract evidence.
Paged pair reports expose bindingId and followUp provenance, including exact parent quote/marker,
offsets and hop, rather than presenting a followed source as a direct manuscript citation.
