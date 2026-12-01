# Delivered-evidence reuse: final-review development test

**Reject the evidence shelf as a default.** Both masked model judges found three material ties,
zero wins and zero losses against a competent final reviewer. The shelf increased combined
prepared JSON input size by 22.8% without changing useful citation decisions. This result
establishes no advantage over native GPT, live acquisition or natural missing-citation accuracy.

## Change and comparison

December 1, 2026, base `517fb31`. The earlier [v8 study](citation-review-acquisition-v8-results.md)
found occasional useful delivered details missing from final reports. The hypothesis was that
grouping exact already delivered windows by source could improve the final decision without
another retrieval or critique turn. The new stateless
[`projectDeliveredEvidence`](../evals/agents/delivered-evidence-projection.ts) groups complete
JSON windows, deduplicates identical receipts, rejects conflicting IDs, preserves text/UTF-16
offsets and PDF provenance, and reports whole-window omissions under a serialized-byte cap.
The caller retains delivery provenance, authorization and revision-fencing responsibilities.

For each exposed family, both fresh reviewers received the same complete original target,
bibliography, competent scope-sensitive instructions and chronological source-tool results.
Historical model answers, submitted assessments and outcomes were removed. The candidate also
received the deterministic shelf; it contained no new evidence, semantic summary or relevance
labels. All 49 unique windows across the three common packets fit; none was omitted.

The fixed input captures are the original v8 guided arm's final dispatches: GIS request 7,
method request 5 and astronomy request 7. Selecting known development weaknesses is deliberate;
these are not fresh or held-out paper families. Neither condition acquired sources anew. The
comparison tests final-review representation, rather than the whole RAi tool package against
ordinary ChatGPT. The [machine summary](evidence/delivered-evidence-reuse-development.json)
records capture/request hashes, counts and judgments without publishing raw manuscripts or transcripts.

## Frozen method

The plan preceded implementation. Input selection, complete requests, common instructions,
response schema, implementation/runtime/lock hashes, operator instructions, counterbalanced
dispatch order, limits and the material-usefulness rubric were frozen before new inference.
Requested reviewers were `gpt-6.2-sol`/extra-high through separate Codex subscription operators,
one first final response per slot. Both received requested 10,000-output-token, 1 MB serialized
request and 20-minute settings. Provider enforcement, exact served revisions, internal actions,
tokens and dollars are unavailable. These settings are operator instructions, not a claimed
native API timing or token measurement. Isolation used fresh instructed file-scoped agents;
it was not an OS access-control sandbox.

Two fresh `gpt-6.2-sol`/max judges per family received complete common targets/tool results and
anonymous X/Y first reports. They did not receive shelves, arm labels, cost data or historical
judgments. Style can still reveal a condition. The rubric required a material difference in
citation/support/wording decisions; extra facts, numbers or quotations alone could not win.

The retention gate required, under **each** judge separately, at least two materially useful
wins, zero losses and no added serious unsupported recommendation or unnecessary mandatory
author task. All six reviewer slots and six first judgments completed; no repairs or substituted
reruns were used. First response bytes were preserved before schema or span validation.

## Findings

| Family    | Judge one | Judge two | Practical comparison                                                                                                                                                                            |
| --------- | --------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GIS       | Tie       | Tie       | Both used the already cited bounded polygon-aggregation comparison and kept it separate from the manuscript's GPS-grid experiment. Extra examples did not change the citation decision.         |
| Method    | Tie       | Tie       | Both distinguished crystalline Hamiltonian methods from molecular electronic-structure work, kept Gu's specific contribution unresolved and proposed comparable attribution splits.             |
| Astronomy | Tie       | Tie       | Both separated a model's time to zero-age main sequence from chemistry-derived clump-phase durations. Both left the original typical-population comparison and clock interpretation unresolved. |

Both judges counted zero serious unsupported recommendations and zero unnecessary mandatory
author tasks in both conditions. These are provisional model assessments, not human false-alarm
rates or researcher acceptance. Both also noted that the candidate method report labeled the
unsplit five-work sentence `supported` although its own rationale left Gu's contribution
unverified. The ordinary report used `partial`. The judges still found the proposed practical
edit equivalent; their original tie judgments remain unchanged. A shelf did not fix that
aggregation weakness.

| Mechanical measure                       |  Ordinary |     Shelf |
| ---------------------------------------- | --------: | --------: |
| Complete first reports / planned         |       3/3 |       3/3 |
| Issued paragraphs accounted for          |       9/9 |       9/9 |
| Prepared serialized request bytes        | 1,089,186 | 1,337,634 |
| Exact manuscript assertion spans         |     26/26 |     31/31 |
| Exact actually delivered evidence quotes |     20/20 |     28/28 |
| New source HTTP requests                 |         0 |         0 |

The independent audit found all 57 assertion spans, 48 evidence quotes and frozen pins exact.
Provenance does not prove semantics; more assertions/quotes are not a quality gain. Prepared
JSON bytes are not total operator context, billed tokens, latency, dollars or researcher time.
No project OpenRouter/AWS inference was invoked. Total underlying subscription/project costs
remain unknown, rather than zero.

## Source-access correction and decision

The original plan included the exposed emcee case. Before new inference, capture inspection
showed that its decisive Goodman–Weare Table 2 comparison was in the prepared corpus but had
never been delivered to either old reviewer. That cannot test reuse of delivered evidence, so
the recorded pre-inference amendment used the planned GIS fallback. The
[v6 correction](citation-review-paragraph-results.md#qualitative-findings) preserves original
outputs/scores and identifies a missed targeted read rather than an ignored delivered witness.

A separate offline exposed-case probe retrieved the missing passage as the second lexical hit
using literal words from the manuscript claim. A second diagnostic-informed query also found it.
The probe's first engineering attempt used the wrong document schema and failed before retrieval;
that failure and corrected attempt are retained separately. Neither generated model judgments
or establishes improved review quality. The result points toward choosing and inspecting the
smallest relevant existing-source passage, without another retrieval engine or a blanket
mandatory critique pass.

Keep the projection as an explicitly experimental instrument. It is not registered in the
hosted/eight-tool catalogs or enabled in the default workflow. Do not spend fresh-family
validation on this rejected candidate, or retune these three outcomes into a success claim.
The next useful hypothesis concerns targeted inspection of permitted selected-source text;
it remains unvalidated. Researcher labels and a genuine pilot remain under #112.

## Engineering evidence and private artifacts

Node 24.22.3 / pnpm 10.32.1: `pnpm format` and full `pnpm verify` passed: 2,209 unit/e2e/security/
failure tests, 100 PostgreSQL and 22 Python tests (2,331 total), plus offline evaluations, build,
Linux container build/runtime and retained workflow rehearsal. The focused projection/acquisition
run passed 34 tests. Independent read-only code review found no actionable correctness issue.
These are engineering results, not citation-quality evidence. Subsequent changes are documentation
and derived summaries only; final formatting and diff checks are recorded separately.

Private `.tools/evidence-reuse/` retains the original/amended plan, freezes, full inputs, exact
first outputs, first judgments and masks, independent audits, analysis, v6 availability/search
probes and verification log. Raw sources/transcripts remain private. The public summary is not
an independently reproduced model experiment. The ready release PR and Amir's owned-source
integration were left untouched.

The subsequent [selected-source experiments](citation-review-selected-source-results.md) tested
literal inspection and section navigation separately. Both failed independent retention gates;
the source-access hypothesis did not become a default or a native-GPT superiority claim.
