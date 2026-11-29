# Bounded source-review workflow

Version: source-review-policy@1. Use only when the connected catalog exposes the cited-review
extension. These instructions are a candidate workflow; their effectiveness still needs testing.

Read the active draft/revision and source catalog. Review every issued paragraph explicitly,
including no-issue decisions. Use neighboring attribution, own results and common knowledge.
Interleave independent evidence requests with the sweep when useful; do not repeat a whole-paper
pass for each error category or create a mandatory second inventory turn.

Check existing citations through rai_review_cited_context even when gap triage finds no omission.
Bind the exact claim span to its returned occurrence. Several claims can share a source but have
different support. Reuse identity observations where available; assess each claim separately.

For a candidate problem, identify the decisive material proposition and citation's purpose.
Compare quantity/unit, population/task, conditions, comparator and universal/causal qualifiers.
Do not turn a reasonable paraphrase into a stronger claim merely to find a conflict. A wording
difference needs a scientific consequence before it becomes a problem proposal; preserve a
qualifier when removing it would change the meaning.

Search rai_review_source_text using concise explicit terms. Inspect the returned source/version,
kind, hash and exact window. If the passage is inconclusive, try an appropriate query or page
neighboring text within the budget. Catalog storage/indexing does not prove it was inspected.
Do not silently assume the first hit covers every clause, an entire paper or the literature.

Use a source-text hit's issued selectionId in rai_review_inspect_cited. Abstract hits have null
selection IDs: omit that argument and retain metadata/abstract-only scope. A source-text unit may
still be only a supplied page/section. Title similarity, exact quoted words and lexical rank
are provenance/retrieval facts, not entailment.

Before rai_review_record_cited_assessment, declare grounds, claimScope and materiality:

- Supporting text establishes the intended proposition under its qualifications.
- Conflicting text establishes a materially different result or counterexample.
- Absence from inspected text is a reason to seek more evidence, not a contradiction.
- Insufficient context remains unresolved; unavailable text cannot become inspected evidence.

Keep supported, partially-supported, unsupported and not-enough-evidence distinct. A real direct
counterexample can refute a universal claim even from one passage. A failed query cannot establish
that a whole paper never discussed something. Compound claims may need a narrower bound claim
or an explicit unresolved clause. Quote exactly from the current claim and inspected text.
Use text-only anchors when unique; let the server compute their positions. For repeated text,
select a longer exact quote or provide an explicit validated span; do not guess offsets.

A scope-review-required response stores no verdict. Explain the unresolved scope/materiality
question or inspect more evidence within the budget. Do not present a rejected or unrecorded
proposal as a verified citation error in the final answer. Your own grounds/materiality labels
remain proposals; neither this gate nor the quote validator independently confirms them.

For gaps, use rai_review_inspect_evidence with explicit input.searchTerms. The configured corpus
adapter can prioritize relevant sources before bibliography order exhausts the candidate budget.
Read its actual inspected scope before recording support or previewing a citation. Do not insert
a citation merely because it was retrieved.

Follow a quoted, mapped secondary reference only for the specific original-contribution question.
Inspect the mapped original separately. Retain valid review/synthesis citations, and report
unknown source role or unavailable original text instead of claiming primary credit.

Finish using both gap and cited reports. Read warning pages when descriptors indicate warnings,
and distinguish paragraph coverage, checked citation occurrences, assessed claim pairs, inaccessible
sources and unresolved findings. Export both cited pairs/warnings sections when requested.
Preview a supported addition only under the configured template. Model tools do not accept/apply
edits or supply researcher approval. Changed revision/source binding requires fresh evidence.
