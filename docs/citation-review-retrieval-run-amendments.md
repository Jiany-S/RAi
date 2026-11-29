# Prospective retrieval-study execution amendment

This supplements the frozen selection protocol in
`docs/citation-review-retrieval-study.md` (canonical LF SHA256
`fea652888ac4e11507dfedfff7413788a9bc6266c952ed873637c4d4bd6a62e7`).
The selection manifest and its original protocol remain unchanged. Freeze this amendment and
the assembled reviewer instructions before the first measured model response. No measured
responses existed when this amendment was written; target grounding was already in progress.

## Feasible sweep scheduling

Operator step 3's aim of finishing the sweep in responses 1–6 is replaced by responses 1–7.
At twenty paragraphs per batch, the 119–120 paragraph papers require six issued batches and
at least seven responses to request and assess them without inventing future batch IDs.
Independent evidence work may still be interleaved once its real IDs are available.

This corrects scheduling arithmetic, not a measured failure. Every paragraph must still receive
an explicit assessment or remain visibly incomplete. The ten-response, sixty-MCP-call and
sixty-minute ceilings, maximum six requests per response, source corpus, paper selection,
controls and scoring do not change. Apply the same feasible scheduling to both MCP arms.

## Shared meaning of support labels

All three conditions receive the same concise support-label definitions in `common.md`.
In particular, an inaccessible source or absence from an inspected excerpt is insufficient
evidence, rather than conflicting evidence. This is the common task contract; the additional
RAi policy remains the experimental workflow intervention. Hash each complete delivered
instruction assembly and pin this evaluator-only amendment separately before the first
measured response. Do not deliver the method, amendment or target-construction records
to the reviewer.

## Source-profile batch composition

The first offline mechanical preflight on the development manuscript returned invalid-limits
for next_batch with maxParagraphs 20/maxBytes 40000: the transport admitted twenty but the
session still used the domain's default ten-paragraph cap. Preserve that first failure.
Before any measured response, the explicit source-snapshot CLI and relay now inject a twenty-
paragraph domain cap; ordinary sessions retain ten. Pin the new implementation and the relay's
resolved reviewLimits configuration at the final tool freeze. Paper selection, targets, source
text and study ceilings do not change. A real-MCP regression checks the twenty-paragraph relay
and the unchanged ordinary cap.

The existing assessment tool has no deferred outcome. Empty findings advances server coverage
and must not be represented as a deferred semantic decision. Measured reviewers leave unread
paragraphs unassessed and list them as deferred in final output. Separately labeled mechanical
fixtures may use scripted empty assessments to traverse batches, but all their semantic
decisions remain unassessed; neither server coverage nor scripted reports count as model work.

## Review hardening before the final tool freeze

PR #173 review found candidate-budget crowding by duplicate metadata observations, implicit reuse
of dynamically admitted windows, and missing follow-up lineage in exported pair rows. Regression
fixes deduplicate before the limit, require explicit retrieved selection IDs, and retain counted
bindings plus exact parent/marker/quote/hop provenance. No measured model outputs existed.

The original selection manifest's preparation-code hashes remain immutable. The original queue
implementation is available in commit 457891996cf736d703a0e4e468113188ba6d3d39; the selection verifier
must explicitly distinguish that historical preparation receipt from the later current tool
implementation. Revalidate native bindings and preserve all reviewer/source/annotation hashes.
Pin the final executable implementation separately before inference; do not treat a historical
preparation hash as proof that the current tools are identical.
