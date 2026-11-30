# Context-preserving assertion review experiment

Status: experimental local profile, November 30, 2026; related to #145 and #144. Existing
eight-tool, optional thirteen-tool and hosted profiles are unchanged. The host reasons; server
operations are deterministic. No backend inference, new dependencies, human decisions or edits.

## Workflow

A reviewer can notice an unsupported detail and still mark its parent statement supported.
Conversely, splitting every sentence can lose scope or ownership. Paragraph accounting detects
neither failure. This intervention adds context-bound material assertions, independent support
and credit states, bounded evidence inquiries and a final reconciliation.

Use three stages, without a full manuscript pass per error type:

1. **Contextual inventory:** read every issued paragraph and its bounded native context. Separate
   statements only when their evidence, credit or action differs. Preserve parent sentences,
   qualifiers and relationships. Distinguish own results/hypotheses, borrowed contributions,
   synthesis, common knowledge and unclear ownership. Account for apparently clean paragraphs.
   Dates, negations and lists are review cues, not automatic errors.
2. **Evidence and relationships:** map sources to the parts they support. Keep identity/version,
   inspected scope, support and credit independent. Before retrieval, name the material question,
   permitted route, possible change and stop condition. Settling a component or grounding a fix
   can help while the whole statement stays unresolved. Do not force reads or chase an older
   original automatically. Before reporting an issue, replay it against unchanged wording,
   nearby attribution and legitimate citation allocation. Do not invent an unseen rescue.
3. **Reconciliation:** compare unchanged paragraphs with assertion summaries. Append newly noticed
   assertions without rewriting existing bindings. Assess each declared assertion and preserve
   unresolved questions. Declared accounting never proves semantic completeness. Accepted edits
   in the existing product require a new revision and re-review; this profile cannot accept/edit.

Reasoning may batch paragraphs. There is no mandatory inference call per assertion or error type.

## Decision rules

| Situation                                                 | Required behavior                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------- |
| Some list items supported, other material details unknown | Retain supported parts; refuse fully supported aggregate            |
| Faithful secondary reporting                              | Assess support normally; decide contribution credit separately      |
| Different sources support different clauses               | Allow joint coverage, rather than every source proving every clause |
| Facts supported, causal/comparative bridge untested       | Retain the bridge as a material obligation                          |
| Scoped example opposes unqualified “no X”                 | Preserve scoped conflict without generalizing to all conditions     |
| No hit, unavailable original or silent abstract           | Unknown evidence; no automatic fabrication or contradiction         |
| Own result or clearly marked hypothesis                   | No automatic external citation; internal result checks are separate |
| Nearby attribution or a review's own synthesis            | Preserve valid credit; no automatic older-source replacement        |
| Established credit question, incomplete recovery          | Retain question and disclose unresolved correction                  |
| Ambiguous ownership/allocation                            | Ask the smallest author question                                    |

Known scoped conflict and unknown remainder can coexist. An accounted inventory can still have
unresolved support and credit; it does not certify full-source reading or literature completeness.

## Research transferred from other fields

These are engineering adaptations without transferred guarantees or claims of research novelty.

| Primary method                                                                                                                            | Adaptation                                                                  | Limit                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------ |
| [CEGAR, Clarke et al., 2000](https://www.cs.cmu.edu/~emc/papers/Conference%20Papers/Counterexample-guided%20Abstraction%20Refinement.pdf) | Replay a suspected defect against original context; refine a lost qualifier | LLM review is not a sound concrete-model checker |
| [Assurance 2.0 defeaters, 2024](https://arxiv.org/html/2405.15800v1)                                                                      | Keep material open challenges beside evidence and grounds                   | A possible doubt is not an established defect    |
| [Tannen's provenance framework, 2017, slides 8–9](https://www.cis.upenn.edu/~val/15MayPODS.pdf)                                           | Record joint/alternative source paths and cluster coverage                  | Declared provenance does not prove entailment    |
| [Selecting Computations, Hay et al., 2012](https://people.eecs.berkeley.edu/~russell/papers/uai12-meta.pdf)                               | Retrieve to settle named uncertainties or ground repairs                    | Qualitative admission; no invented probabilities |
| [Metamorphic testing, Chen et al., 1998 report](https://arxiv.org/abs/2002.12543)                                                         | Test controlled changes that should preserve/change judgments               | Consistency alone is not accuracy                |

[Claimify](https://aclanthology.org/2025.acl-long.348/) motivates information-element coverage.
[Decomposition Dilemmas](https://aclanthology.org/2025.naacl-long.320/) documents context loss and
new noise from decomposition. This workflow therefore preserves context and splits conditionally.

## Implemented contracts

The injected domain workflow reuses native paragraph preparation and selected-source windows.
Bindings retain review/revision/generation, exact file-local UTF-16 spans, native context and stable
assertion/part IDs. Quotes need an actual retained receipt/window and exact scalar-aligned text.
Publication identity remains trusted constructor input, not independent scientific attestation.

Inventories allow monotonic append, keeping old spans, parts, materiality and IDs unchanged. New
assertions remain unassessed. Assessments are terminal per assertion; finish bounded follow-ups
first. Changed evidence scope needs a fresh review. Semantic reassessment history is deferred.
Separate quotas bound bytes, calls, questions, follow-ups and generations. Duplicate/no-new-text
retrieval stops. Edits/reversions invalidate old state, including when an old content hash returns.
Exact bounded native neighbors support continuing attribution.

The separate `rai-assertion-local-mcp@2` profile has strict nested input schemas. Version 1
remains the historical profile used in the dated development study; this changes its catalog.

| Tool                     | Purpose                                                                          |
| ------------------------ | -------------------------------------------------------------------------------- |
| `rai_assertion_context`  | Page native paragraphs/source metadata, or read a compact current checkpoint     |
| `rai_assertion_declare`  | Declare/refine neutral inventories                                               |
| `rai_assertion_inquire`  | Open a bounded question before alleging an error                                 |
| `rai_assertion_evidence` | Read/search selected sources and issue exact receipts                            |
| `rai_assertion_record`   | Validate host proposals and declared support aggregation                         |
| `rai_assertion_report`   | Page inventories, inquiries, evidence, decisions, limitations and unassessed IDs |

Pages return whole items and advancing cursors, or explicit too-small errors. Tools cannot load
paths/URLs, register sources, replace drafts, approve proposals or apply changes. The operator
selects both local files before startup:

```powershell
pnpm review:assertions --draft=C:/private/draft.json --source-snapshot=C:/private/sources.json
```

Use the existing LaTeX/BibTeX draft DTO and `rai-source-snapshot@1`. This CLI indexes `documents`,
not metadata records as full text. It starts no public listener/panel and supplies no hosted
ownership, shared remote revocation or durable reports.

## Compact working state and controller export

`rai_assertion_context({section: "checkpoint"})` returns `rai-assertion-checkpoint@1`.
An optional `assertionId` focuses an issued binding; an unknown or obsolete ID returns no focus.
The default selects the next unassessed assertion, then an unresolved terminal assessment.
It includes revision/generation, source-catalog hash, counts, remaining byte/call quotas, current
part IDs/statuses, the latest question/stop reason, and exact-text/evidence page offsets. It
does not copy draft/source passages. Read those pages before judging or quoting their content.

Navigation suggestions are conservative hints; every mutation still runs its existing guards.
A stopped inquiry cannot be revived by reading a checkpoint. A new question must be distinct
and within its original quotas. An in-flight source request suggests waiting. A terminal
assessment points to its retained decision; it cannot be replaced. Mutation errors include a
current checkpoint where possible. SDK input-schema errors occur before the adapter callback;
recover with the context checkpoint instead of treating the error as a successful result.
Checkpoint reads accept offset zero and respect `maxBytes`, returning `PAGE_TOO_SMALL` explicitly.

For the injected evaluator, attach the **same** workflow used by the tool server as the optional
`workflow` read port, and freeze `protocol.reviewState` before inference:

```typescript
const state = assertionReviewCheckpoint(workflow.summary());
const reviewState = {
  version: state.version,
  reviewId: state.reviewId,
  revision: state.revision,
  generation: state.generation,
  sourceCatalogSha256: state.sourceCatalogSha256,
};
// runAssertionReviewExperiment({ ...inputs,
//   protocol: { ...frozenProtocol, reviewState }, workflow });
```

The controller supplies a fresh compact checkpoint in each model observation and records the
complete retained snapshot as `workflow-report` in the explicitly selected private recorder at
every stop, including invalid/partial attempts. The selected instructions should tell the model
to finish its review and disclose unresolved work; report-pagination calls are unnecessary for
export. The original transcript and first outputs remain intact. This is working memory, not
automatic transcript compaction or semantic reassessment. Old transcript-only runs retain their
path when neither port nor pin is selected; selecting only one is refused.

Changed review, draft generation or source-catalog binding stops the run as stale, including an
edit/revert and a change during inference before the next tool dispatch. A stale final judgment
is not returned as current; its first response remains in the trace. Export failure is explicit
(`report-export-failed`), not a successful export. `workflowReport.matchesProtocol` describes the
captured snapshot binding and is null when export cannot be established. A finished model action
does not prove the exported accounting is complete. Inspect reconciliation and unknowns.

The collector uses the existing recorder; no model tool selects an output path or writes a file.
The stdio CLI still keeps state in memory and does not implicitly persist private manuscripts.
No new tools, dependencies, backend inference, vector store or durable memory service are added.

## Evaluation boundaries

- Domain and real-SDK tests establish bindings, consistency, quotas and failure handling. They
  cannot establish discovery of every fact or correct semantic judgments.
- Paired subscription-proxy development reviews explore prompts and bounded search/read. They
  are not ChatGPT product measurements, paid API tests, human gold or fresh held-out manuscripts.
  Record unknown served revision, usage and underlying cost.
- Researcher benefit needs frozen unseen families, adjudicated assertions/controls, matched
  sources/budgets, preserved first outputs and real review time/acceptance. Preserve older negative
  studies and do not tune held-out labels.

New preflight checks native masked prose, scalar-aligned UTF-16 and document text plus metadata
abstracts as separate scoped containers. It does not repair or rescore old first outputs. Chunks
remain independent excerpt collections. Plain-text-to-LaTeX conversion needs an explicit map.

The injected evaluator pins instructions/tools/data/runtime/model/budgets and records every first
response before validation. Invalid/partial/stale/budget attempts remain denominators. No default
model, provider fallback or paid CI inference. The optional private file relay preserves exact
first bytes before parsing and only connects to an explicitly assigned model operator.

Measure material assertions missed, grounded findings/repairs, harmful additions, unresolvedness,
useful evidence, failures, time and cost separately. Category agreement can hide a correct scientific
explanation. Controls include citation order, source-role independence, removal of sole support
producing unknown, valid own results/attribution/synthesis and unsupported causal bridges.

Run `pnpm format` then `pnpm verify` with Node 24+, pnpm 10.32.1 and Docker. The dated study report
records actual results; passing software tests alone never demonstrates superior manuscript review.

See the [dated development results](citation-review-assertion-results.md) for matched reviews,
literal-binding checks, operational failures and the limits of the observed calibration difference.
