# Discovery before selected verification

The bottleneck is obtaining useful inspected text within a small request budget. In the
[Gala development run](citation-review-acquisition-results.md), eager verification exhausted
12 requests with no text, while ordinary search acquired two useful abstract sources in seven.
This implementation repairs that acquisition path. Improved citation accuracy remains a separate
claim requiring a matched comparison.

The [five-family follow-up](citation-review-acquisition-v8-results.md) did not meet its retention
gate for the additional four-step guidance. Retain the acquisition implementation and prefer the
competent common instructions as the starting configuration. The candidate below records the
tested hypothesis; it is not a validated extra review pass.

## Experimental candidate

1. Read the claim and surrounding attribution. Identify the proposition, conditions,
   comparison/metric, quantifier and existing credit. Select the smallest unanswered evidence
   question instead of running one pass for every error label.
2. Search one index and inspect actual abstract previews. Select relevance before optional
   identity checks. Refine a topical query, use a known identifier or read a selected PDF
   according to what could change the decision.
3. Keep a concise frontier: what inspected text establishes, what remains unknown and which
   action might resolve it. Stop when answered or acquisition cannot usefully continue.
4. Assess support and credit separately. Freeze acquired sources before starting a new paragraph
   review. New sources cannot extend an existing review's grants, receipts or acceptance.

| Obligation                 | Potential evidence                              | Insufficient by itself                    |
| -------------------------- | ----------------------------------------------- | ----------------------------------------- |
| Some method can do X       | Applicable inspected witness                    | Title or different task                   |
| Most systems do X          | Evidence about the stated population/proportion | Several examples                          |
| A beats B on metric M      | Actual comparison, conditions and metric        | Separate unrelated results                |
| X causes Y                 | Evidence for that causal relation               | Association alone                         |
| Review synthesizes results | Applicable synthesis or joint coverage          | Automatically selecting the oldest source |

These are prompts, not backend semantic rules. Unavailable text stays unknown; exact quotations
establish provenance, not entailment. A narrower example does not disprove a broader statement or
make an author rewrite mandatory. Clear nearby attribution, original results and common knowledge
can pass.

## Implementation

`src/connectors/discovery.ts` defines typed literal topical terms separately from the existing
title resolver. Crossref uses `query.bibliographic`; arXiv searches all fields with safely quoted
phrases. Exclusive `beforeYear` uses Crossref publication date or arXiv first submission, not the
date the inspected revision existed.

The injected `createSourceAcquisition` domain port immediately returns observed metadata, actual
abstract preview and opaque observation ID. Cached queries/continuations need no new HTTP. Unknown
canonical identity does not hide retrieved text. Optional selected verification uses the originating
primary index and its known ID; failed IDs do not trigger title replacement. Plausible unlinked
works stay ambiguous. Primary consistency is not independent corroboration or semantic support.

Queries, observations and retained bytes are bounded. Revision/generation/scope checks fence
asynchronous replies and latch observed drift. Abstract exports include snapshot/hash and lineage
with actual provided ranges and unread tails. Export means available text for a new session, not
that every exported character has been read.

The explicit `prepareArxivSourceText` application adapter accepts a trusted-host-selected observed
record, not a model-supplied URL. A consistent explicit version determines one canonical PDF route
through a supplied counted transport. Existing extraction/worker limits stay unchanged. Continuous
Unicode-safe units reuse the existing corpus. A sidecar binds raw PDF, extracted text, physical
page locators, parser/configuration, snapshot and selection. Scope/warnings must accompany the
snapshot: grouped units are not author sections, graphics/tables/reading order are unverified, and
a multi-page group has no invented single page number. No source-reference edges or contribution
roles are inferred.

The public composition counts transport dispatch attempts, including retries. Private evaluator
capture additionally persists intent before dispatch and bounds retained response streams; an
unfinished crash record has unknown outcome. Redirects/arbitrary paths are refused, cached reads
survive network exhaustion, and bounded capture/replay does not measure native latency. No backend
model, new dependency, default MCP registration, hosted grant, acceptance or UI is added.

## Research and course rationale

- [PaperQA](https://arxiv.org/html/2312.07559v2), section 3, separates adaptive discovery, evidence
  gathering and answering. We adapt that control structure with ChatGPT as reasoner; its reported
  QA results do not establish RAi performance.
- [VeriScore](https://arxiv.org/html/2406.19276v1), section 2.1 and appendix A, motivates preserving
  context and relations in claim extraction. RAi retains unknown separately from positive conflict.
- [Sufficient Context](https://arxiv.org/html/2411.06037v3), sections 3–5, distinguishes relevant
  retrieval from evidence sufficient to answer. More text is not automatically better judgment.
- The [arXiv API manual](https://info.arxiv.org/help/api/user-manual.html) documents distinct title,
  abstract and all-field queries. Exact-title resolution is not topical discovery.

EECE 503P C5 (tools, pages 12–16) motivates small typed interfaces; C6 (memory, page 13) motivates
concise relevant state; C9 (evaluation, pages 8–12 and 16–17) motivates component, trajectory and
end-result measures. The project rubric (pages 4–5) calls for matched conditions, traces, ablations
and rival explanations. Course material is design guidance, not independent research labels.

## Evaluation commitment

Ordinary and guided reviewers receive identical topical/ID/abstract/PDF tools, request caps, action
limits and complete target context. The new ledger is common to both; this isolates the short
workflow guidance, not the entire effect of adding tools. Historical preparation stays reproducible.

Use Gala only as exposed development. Freeze code, prompts, operator assignment, eligibility,
questions, access, budgets and judging before new families. Preserve missing enrollments, partial
runs and first invalid outputs. Judge whether actual inspected text answers predeclared core or
narrower useful parts; report unsupported decisions and author burden separately. Model judging
is provisional. Natural-gap recall, human usefulness, native ChatGPT superiority and dollar savings
need other evidence.
