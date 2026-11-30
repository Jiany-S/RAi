# Tool recording contracts

Use the live tool schemas as authority. This skill is versioned with the RAi foundation, not a
substitute for server validation. Copy session/revision/batch/paragraph/evidence IDs from tools.

| Tool                                    | Purpose                                                                      |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| `rai_review_open`                       | Open explicitly supplied LaTeX/BibTeX source text in one review session      |
| `rai_review_next_batch`                 | Obtain bounded context for the next unassessed paragraphs                    |
| `rai_review_record_assessment`          | Record an attributed model proposal for every issued paragraph               |
| `rai_review_report`                     | Inspect coverage, unresolved/stale findings and evidence/preview state       |
| `rai_review_inspect_evidence`           | Prepare source identity and bounded inspected text without backend inference |
| `rai_review_record_evidence_assessment` | Record a semantic proposal with validated exact quotes                       |
| `rai_review_preview_citation`           | Prepare a supported citation insertion under the selected template           |
| `rai_review_export`                     | Export the report/proposal; does not approve or write a remote document      |

Batch records carry the issued `batchId`, current `revision`, `attribution: {host, model}`,
and `paragraphs: [{paragraphId, findings: [...]}]`. Each finding contains exact `claim`, `kind`,
`reason`, and `ambiguous`. Include all issued paragraphs exactly once. An empty `findings` list
means inspected with no proposed gap. A duplicate/conflicting claim is not a way to override an
earlier assessment. On rejection, inspect the returned error and correct the whole batch.

The full tool envelope is
`{sessionId, revision, assessment: {batchId, revision, attribution, paragraphs}}`.
The outer and inner revisions must both be current. For preparation send
`{sessionId, revision, claimId, input: {}}`, or put explicit search terms inside
`input: {searchTerms: "..."}` rather than at the top level. With public-index access, use
`input: {searchTerms: "...", discoveryOnly: true}` to review provider observations without
verifying each lead. Refine the query or pass `input: {candidateId: "<returned id>"}` to verify
one observation in the current claim and review generation. Use the verified evidence ID for
subsequent assessment or preview.

Evidence records contain the session/revision/claim/evidence IDs and
`assessment: {attribution: {host, model}, answer: {label, explanation, sentenceQuotes, abstractQuotes}}`.
The `abstractQuotes` name is retained for compatibility and refers to the actual inspected input
even when its declared scope is a selected full-text passage. Use zero-based half-open UTF-16
offsets into the exact claim and inspected text. A quote is `{start, end, text}`. Decisive labels
require exact quotes from both texts; insufficient evidence may have empty arrays.

Mapped references are source-local markers and target metadata, not established claim relevance.
Prepare new evidence for a changed passage. The server stores prepared evidence; send IDs and the
assessment, never a replacement evidence object or fields claiming human approval.

The local human panel is a separate operator channel. Do not request its CSRF capability, forge
its decision payload, or turn a researcher preference into an approval receipt. If a draft changes,
refresh the report and context instead of retrying old inputs against the new revision.
Only the read-only `rai_review_report` allows `{sessionId}` without a revision, so it can return
the latest handle after a human edit/apply. Use that revision for subsequent tool requests.
