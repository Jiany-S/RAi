# Host-driven citation review

`createCitationReview(draft, { reviewId })` creates an isolated in-memory review.
The host assigns a unique session ID and validates its draft input before calling
the typed domain API. The core performs no model calls, network requests or file
writes. Shared paragraph preparation and claim binding keep the injected legacy
runner compatible with the host workflow.

1. Call `nextBatch()` to get bounded paragraphs, source spans, citation context,
   instructions and a revision-bound batch ID. A retry returns the outstanding
   batch. At most one batch is outstanding.
2. Call `recordAssessment({ batchId, revision, attribution, paragraphs })` with
   exactly every issued paragraph ID once and an explicit `findings` array for
   each. An empty array means the host model inspected that paragraph and proposed
   no gap. Missing IDs, extra IDs, stale or replayed batches and unbound claims
   fail atomically with a static error code.
3. Read `summary()` for coverage and unresolved proposals separately. Complete
   coverage means every supported paragraph was assessed; it does not mean all
   citation gaps are resolved or that cited sources support the claims. Parser
   warnings, oversized paragraphs and the paragraph cap keep coverage partial.
   A null next batch can therefore accompany partial coverage.
4. Call `updateDraft()` after every edit, including a proposed citation insertion.
   Every changed project revision invalidates all coverage and issued batches.
   Old proposals and decisions remain in bounded stale history. They are never
   silently reported as resolved. Reverting the text does not revive old batches.

Model records always create attributed proposals. Attribution labels are supplied
by the host and do not verify a model's identity. Human decisions are available
only through the separate capability passed to `attachHumanDecisions`. Never
register this capability as a model tool. Capability separation does not provide
authentication: the transport must authenticate the human action and derive the
actor from that trusted action. Confirming a finding leaves it unresolved;
rejecting it retains its record and decision while excluding it from the current
unresolved list. Citation edits and approvals belong to the host's separate flow.

The trusted decision input is `{revision, findingId, batchId, decision, actor}`.
Use the current finding's `batchId`; text reversion does not revive an old
human decision. Duplicate findings within an assessment are rejected atomically.

Sources, batches and returned reports are copied so callers cannot modify review
state through shared references. Limits cap prepared paragraphs, batch count and
bytes, assessment bytes and stale history. A review is memory-only; process
restart requires a new session and new coverage.
