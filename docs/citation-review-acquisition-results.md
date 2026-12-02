# Fresh public-metadata acquisition pilot

**The ordinary search reviewer acquired useful abstract evidence; the current RAi preparation
path did not.** Both correctly left the broad inquiry unresolved. This identifies a source
acquisition problem, not a demonstrated loss of GPT's citation judgment. The paragraph
[interface regression](citation-review-paragraph-results.md) remains a separate result.

| Condition                        | Model action responses | Wrapper tool calls | HTTP dispatches | Returned abstract observations | Useful quoted works |
| -------------------------------- | ---------------------- | ------------------ | --------------- | ------------------------------ | ------------------- |
| Ordinary Crossref/arXiv adapters | 5                      | 7                  | 7               | 15                             | 2                   |
| Existing RAi public preparation  | 2                      | 1                  | 12              | 0                              | 0                   |

The 15 observations include repeated retrievals and are not 15 distinct/relevant papers. All
19 HTTP responses were 200. Both runs finished with partial reviews accounting for all six
issued units; neither proposed a new citation or imposed an unsupported correction. Fewer
model turns did not make RAi's acquisition useful in this case. No precision/recall score is
justified: the inquiry had no planted positive or human-confirmed citation-error label.

## Frozen scope

The input was the complete unchanged [Gala paper](https://joss.theoj.org/papers/10.21105/joss.00388),
not one of the earlier study manuscripts. A targeted title/DOI/alias search found no prior hit
in the inspected research artifacts; this is new development material relative to that search,
not a held-out or model-training-unseen claim. Earlier target/source families and the newly
exposed Altair probe were excluded.

Publisher JATS returned 406. The official two-page, CC BY 4.0 PDF was retained, hashed and visually
checked, then explicitly transcribed to generic native TeX/BibTeX. All three main paragraphs,
acknowledgements, five references and five citation occurrences were preserved. Six units include
two headings. This preparation is an experimental representation, not validated product PDF input.
Three shared publisher requests prepared the input; they are separate from per-arm acquisition.

One neutral inquiry selected the introductory numerical-tools/shared-orbit-integration statement.
It did not assert a missing citation or provide a desired source. Both fresh operators received
the identical complete context/bibliography, no prepared source observations, and the same
Crossref/arXiv access and ceiling of **12 actual HTTP dispatches**, including internal resolution
and retries. Redirects were not silently followed. Both could refine queries, batch literal calls
and stop with unknown. Target-original/repository lookup was prohibited. No general web search
or full-text downloader was available. This is an index-constrained acquisition comparison,
not ordinary native ChatGPT with its normal search tools.

The same requested `gpt-6.1-sol`/high subscription proxy, runtime Node 24.22.3/pnpm 10.32.1,
input/code/catalog/instruction pins, eight-action/16-tool/20-minute limits and capture policy
were frozen before inference. The code was the unchanged public preparation port; the small
evaluation adapter lived outside default/CI paths. Each condition had its own live observations
and caches. Source-access hashes describe index policy, not a static result corpus. Operators
chose different query sequences, so query quality, packaging and eager verification are not
causally isolated. Live index responses may also vary. Operator setup text was clarified before
RAi's first action; its frozen review instruction was unchanged. Exact served revision, tokens
and underlying costs were unavailable. No paid project API/AWS inference was invoked.

## What the evidence supports

A separate condition-masked model judge found the ordinary reviewer acquired narrowly useful
pre-2017 evidence from **galpy** (`arxiv:1412.3451v1`) and **Superbox**
(`arxiv:astro-ph/0007226v1`). Their abstracts bear on concrete numerical-tool/orbit-integration
examples. They do not establish the field-wide majority of problems or how many share base code.
The journal identifiers attached to metadata do not turn inspected preprints/abstracts into
inspected journal full text or independent corroboration.

RAi returned five verified identities, all without inspected text. Those titles are possible
leads, not semantic evidence. Its abstention was appropriate. Neither outcome proves that
the original generalization is correct, incorrect, common knowledge or necessarily citation-worthy.
Any future example-only wording would need author agreement and attribution; neither reviewer
imposed that change. Other existing-citation support and implementation/adoption claims remain
uninspected. Issued-unit accounting is not whole-paper source verification.

All **26/26 assertion spans** and **3/3 evidence quotes** exactly matched supplied text; all seven
first outputs, code/input/catalog pins and captured HTTP hashes passed audit. Those checks
establish provenance, not semantic truth. The model judgment is provisional, not #112 researcher
annotation, acceptance or review-time measurement. Seven controller responses had unknown costs;
known subtotal zero is not total inference/project cost zero.

## Concrete failure and next implementation

`createPublicIndexEvidence` queried Crossref/arXiv, then eagerly identity-checked five candidates.
Two discovery requests plus two checks per candidate exhausted the 12-request cap while returning
no readable text. The arXiv resolver uses literal quoted title search; feeding it a long topical
query does not make it broad scholarly search. The ordinary reviewer could inspect results and
refine queries before spending the remaining budget.

Prioritize a small discovery-first flow under #144/#145:

1. Return bounded discovery metadata and any actually retrieved abstracts, with explicit observed
   provenance and unconfirmed identity. Let ChatGPT select relevance or refine its query.
2. Verify only explicitly selected candidate identities; do not certify semantics or silently
   replace a cited work. Identity confirmation and text availability stay separate.
3. Preserve actual request/cache/budget accounting and exact source versions. Freeze selected
   acquired evidence before creating a paragraph session; no hot source-grant changes.

Use Gala/Altair now as exposed development regressions. Freeze another paper family and compare
the revised workflow against competent equivalent search before claiming improvement. Do not
reinterpret fewer wrapper calls, metadata matches or careful abstention as an acquisition win.

Private artifacts under `.tools/performance-next/v7-acquisition` retain originals, representation
and exclusion checks, protocol/adapter, first outputs, raw HTTP bodies, partial reviews, audit
and masked judgment. The [public machine summary](evidence/citation-acquisition-v7.json) is a
report, not independent clean-checkout inference replication.

## Follow-up using the recorded index responses

The public-index adapter now supports discovery before exact identity verification. The first
call returns bounded provider observations. A second call verifies one observation selected by
its claim- and generation-bound ID. Combined discovery and verification remains available.
Citation approval requires verified support and a researcher decision.

The replay used the original Gala broad query and byte-checked response bodies. The fixed
refinement was `galactic dynamics` from the ordinary arm's capture. All requests matched their
recorded URL. No new index responses or model outputs were generated.

| Path and dispatch ceiling | Broad dispatches | Broad observations with abstract | Total dispatches after refinement | Refined observations with abstract |
| ------------------------- | ---------------- | -------------------------------- | --------------------------------- | ---------------------------------- |
| Combined, 12              | 12               | 0/5                              | 12                                | Unavailable at ceiling             |
| Discovery first, 12       | 2                | 0/5                              | 4                                 | 2/5                                |
| Discovery first, 2        | 2                | 0/5                              | 2                                 | 0 candidates                       |

The combined call verified five identities. The discovery calls returned unverified
observations. The counts measure retrieved text. Usefulness and citation accuracy require a fresh
review. A separate deterministic application regression exercises the explicit selection.
With six dispatches the exact selected fixture returned its abstract. Under a four-dispatch
ceiling the same selection remained unverified with no inspected text. The same regression
suite rejects foreign and reverted handles before dispatch and tests the owned response-size
bound.

```powershell
pnpm exec vitest run --project unit tests/unit/citation-review-live.test.ts
```

### Live request-budget check

A separate engineering probe used the existing product review session and public Crossref/arXiv
transport to look up enCIFer after the discovery change. The claim was taken from the published
software-review case, and the probe supplied its search query and expected public DOI. Neither call
asked a model to judge support.

| Process request ceiling | HTTP dispatches | State after selecting the discovered work                                     |
| ----------------------- | --------------- | ----------------------------------------------------------------------------- |
| 2                       | 2               | Unverified. No text attached to the verification result.                      |
| 8                       | 4               | Verified DOI `10.1107/s0021889804003528`. The available abstract is attached. |

Both runs found the target as an abstract-only discovery observation in their first two dispatches.
All six responses were HTTP 200. The tighter allowance left no request for confirmation. Each review
retained one unresolved finding and zero approvals. Use an allowance that covers candidate confirmation
when a user needs a verified suggestion. A discovery-only result remains a lead. The exact title and
target DOI make this a transport and safety check with known inputs. The model comparison uses a separate
protocol. [Primary software citation](https://doi.org/10.1107/S0021889804003528)
