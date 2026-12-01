# Fresh manuscript citation-review pilot — November 30, 2026

The pilot did not establish an overall advantage over a strong ordinary reviewer.
Every delivered review caught its applicable labeled targets. Generic use of RAi reduced source retrieval,
but added substantial bookkeeping. One guided attempt failed in the subscription relay/controller.
This supports simplifying the model-facing workflow before claiming a performance advantage.

## What was tested

Nine real model attempts used the same requested `gpt-6.1-sol` / high reasoning through isolated
Codex subscription operators: three articles under three conditions. This was actual model
reviewing, not the earlier scripted export test. Exact served revision, internal compute, tokens
and dollar cost are unknown. This is a subscription-proxy development pilot, not native ChatGPT
product execution or an independently replicated, controlled API benchmark.

Each condition used one fresh operator for its three ordered papers. Prior operator context
persisted, so these are not independent model replications.

| Complete source article                                       | PDF pages | Prose/caption units | Issued units including heading |
| ------------------------------------------------------------- | --------: | ------------------: | -----------------------------: |
| [Pooch](https://joss.theoj.org/papers/10.21105/joss.01943)    |         3 |                   6 |                              7 |
| [PyVista](https://joss.theoj.org/papers/10.21105/joss.01450)  |         3 |                   8 |                              9 |
| [emcee v3](https://joss.theoj.org/papers/10.21105/joss.01864) |         2 |                   7 |                              8 |

These are new manuscript families for this evaluation, not guaranteed unseen in model training.
They are short scientific-Python software articles, with related libraries and shared community
context. They do not represent all research disciplines or long manuscripts. UMAP was excluded
by the predeclared minimum of four references; no paper was replaced after model outcomes.

Publisher JATS was converted explicitly to native LaTeX: complete body prose, captions and list
items, normalized XML whitespace, mapped citation keys and escaped special characters. Reference
fields were transcribed without correction. The Summary heading remained an issued non-claim
unit. Code was supplied separately as context; figure pixels were outside semantic review.
This does not validate the product's PDF-import path or certify a venue citation style.

Each condition received the same complete draft representation, bibliography, selected-source
catalog and primary metadata observations. Nine cited source works were acquired before mutation
and split mechanically into fourteen full-extraction blocks. Other works remained metadata-only.
No unmodified target article was supplied as a shortcut to recovering its changes. The matched
prepared evidence also gives the ordinary reviewer the metadata facts RAi would otherwise need
to retrieve: this pilot cannot isolate a live source-acquisition advantage.

Conditions were a competent ordinary attached-file/search reviewer, actual six-tool RAi with
generic review instructions, and those same tools plus RAi guidance. Both RAi conditions received
the current checkpoint and automatic report export. Bounded source access, papers, requested
model/reasoning, 80-action/79-tool ceilings, 30-source-call cap and stopping rules were frozen.
The two RAi catalogs and state configurations matched; their semantic instructions differed.
Every first response, failure and partial report was retained. No paid API inference was run.

## Labels and judging

There were four controlled changes: two software-work citation swaps, one removed original-work
citation, and one inflated universal performance comparison. One additional **natural** PyVista
reference conflict was preserved: its NumPy title/authors/year identify the 2001 work while its
DOI identifies a different 2011 work. That conflict requires deciding which work was intended,
not automatically replacing it or declaring a fabricated source.

Six scoped controls covered three author-owned software contributions and three legitimate
nearby/link/method-attribution cases. An unknown support question is not automatically a missing
citation. Planted-citation recovery is separate from substantive citation necessity: in particular,
the Mayavi-to-Hunter swap can warrant a credit question without proving that an uninspected
Hunter paper never mentions Mayavi.

An independent reasoning model prepared reference annotations before inference. Another model
judged outputs with condition labels hidden and slot assignments changed between papers, using
complete surrounding paragraphs, source texts and actual observed evidence. Output style could
still reveal the intervention. These are provisional **model** labels and adjudication, not expert
or researcher gold. Disputes were retained. There is no full set of natural missing-citation labels.

## Results

| Condition                       | Reports delivered | Labeled issues correctly delivered | Citation false alarms on assessed controls | Source calls | All tool calls | Recorded model-action steps |
| ------------------------------- | ----------------: | ---------------------------------: | -----------------------------------------: | -----------: | -------------: | --------------------------: |
| Ordinary reviewer               |               3/3 |                                5/5 |                                        0/6 |           14 |             14 |                          17 |
| RAi tools, generic instructions |               3/3 |                                5/5 |                                        0/6 |           11 |             78 |                          81 |
| RAi tools, workflow guidance    |               2/3 |                                4/5 |                          0/4; 2 unassessed |           16 |             70 |                          72 |

The undelivered guided issue was not a demonstrated semantic miss. A malformed record stopped
that paper's attempt; it remains in the planned denominator. All eight delivered reviews
explicitly assessed their issued units. Declared accounting still does not prove that every
material assertion was discovered or that unresolved questions were settled.

All completed reviews caught their applicable planted changes and the natural identity conflict.
The inflated dynesty comparison was correctly narrowed or deleted: the inspected source's
section 5.5/Figure 10 is a bounded three-parameter regression/configuration/metric comparison,
not a universal lower-bound ranking for every model and sampler setting.

There were small qualitative differences. Both RAi reviews made the unresolved intended-NumPy-work
decision more explicit. One ordinary-review rationale expanded the original limited scope into a
broader one; its optional editing request remains disputed rather than an established natural
citation error. One guided citation insertion contained two literal backslashes before `cite`,
making direct copying into TeX unsafe despite correct work recovery. No citation patch was applied.

| Engineering diagnostic                        | Ordinary | RAi generic | RAi guided |
| --------------------------------------------- | -------: | ----------: | ---------: |
| Exact native assertion spans                  |    54/54 |       23/23 |      40/40 |
| Exact observed-evidence quotations            |    17/17 |         6/6 |      10/10 |
| Returned source-text bytes, including repeats |  154,506 |      85,738 |    118,089 |
| Repeated source-text bytes                    |   17,771 |       2,500 |      3,880 |

Assertion granularity differed, so these counts do not measure comparative material coverage.
Literal correctness is provenance evidence, not semantic correctness. The generic RAi condition
read fewer bytes and made three fewer source calls without losing a labeled issue in this set;
that retrieval saving did not offset its administrative actions. Of its 78 tool calls, 67 were
declarations, inquiries or records, including one rejected record.

The controller allowed one tool action per model response. These are recorded review actions,
not verified provider inference counts or billed token totals; native hosts may batch calls.
Serialized controller requests totaled about 1.44 MB ordinary, 10.09 MB RAi generic and 9.88 MB
guided. Those are byte workloads, not token or cost estimates. Operator context also contained
filesystem delivery/serialization steps. Proxy elapsed time was about 9.6, 23.2 and 24.2 minutes
respectively, summed across the three papers, including the failed guided attempt. It is not
native API latency, researcher review time or a reliable deployment speed comparison.

## Failure analysis and next changes

1. **Move bookkeeping out of model turns.** Keep exact bindings, source provenance and coverage,
   but batch or internally compose declarations/inquiries/records. The current single-action
   loop spends most RAi calls managing these mechanics. This is a priority over more prompt text.
2. **Reuse inspected evidence within the actual authorization boundary.** The generic RAi model
   reused a Goodman passage for a second assertion. The current assertion-specific receipt guard
   rejected it, requiring a new read whose returned text was already inspected. Permit explicit
   current-review evidence links while preserving source grant, work/version/hash, generation
   and exact-quote checks. Cross-review or stale evidence must remain invalid.
3. **Harden transport and formatting.** The failed guided record serialized empty/single-item
   evidence arrays as null/an object through PowerShell. SDK validation correctly rejected it;
   the evaluator's sanitized unknown-error policy then ended the attempt. A canonical JSON relay
   and bounded safe schema feedback need separate validation. The first error and an unsolicited
   subsequent response were retained; the latter was never served. Server citation previews
   should handle TeX escaping instead of relying on model-written copy instructions.
4. **Test acquisition and researcher value separately.** A new frozen trial should exercise useful
   missing-source retrieval rather than supplying every condition the same prepared metadata.
   Keep a competent ordinary search baseline and equivalent allowed access. Use researcher-labeled
   natural gaps/controls and real review time before claiming practical superiority. Do not tune
   on this pilot and relabel its cases as fresh validation.

One source PDF displayed an arXiv v1 stamp from 2010 and a printed draft header from 2024. The
artifact was preserved. A compilation date alone does not prove a different work/version, and
unselected or unavailable source text never established contradiction or fabrication. Initial
nonexistent v2 URL failures were resolved to the official v1 histories before inference; denied
or unavailable copies and software/book metadata-only limits were retained.

## Evidence and limits

The [machine summary](evidence/fresh-citation-pilot-v5.json) records outcomes and metric denominators.
All 170 captured first-response hashes, effective input matches, prelabel pins and implementation
pins passed the final integrity audit. Both RAi conditions exported every retained report,
including the failed one, without model report-pagination calls. No researcher acceptance,
automatic edits, hosted ownership or semantic completeness was created by those exports.

The implementation tested was `dd82f5f6527887154a2e5448f47294dffad7079f`, Node 24.22.3 and
pnpm 10.32.1. Its complete local verification and
[Linux CI](https://github.com/Jiany-S/RAi/actions/runs/46436338441) passed before these model runs.
The study adds no production behavior or dependencies. Budgeted OpenRouter/AWS inference was
not used; subscription usage and underlying dollar costs remain unknown, not zero.

Private artifacts remain under `.tools/performance-next/v5/fresh`: original publisher artifacts,
explicit representation maps, matched frozen inputs/prompts/catalogs/code hashes, first responses,
receipts, full/partial reports, condition-blinded adjudication and audit scripts. The public
summary alone is not clean-checkout data availability or independent inference replication.
This pilot does not close #145, the human-annotation/pilot work in #112, or native ChatGPT acceptance.
Earlier negative and calibration studies remain unchanged.

## Follow-up with citation issues documented in public revisions

A fresh comparison on two selected manuscript excerpts exposed a failure in the owned review
workflow. Ordinary review delivered both reports and identified three of the four documented
issues. Both attempts through the owned MCP surface stopped on an evidence-ID conflict after
refining a query. The stopped attempts establish a delivery failure. They leave detection on
those four opportunities unassessed.

### Input and scoring

The comparison used faithful TeX paraphrases of the relevant pre-correction sections with
the retained references. ID10M-JAM supplies one omitted source in an otherwise valid
related-work citation group. The corresponding ACL Anthology correction identifies the omission.
The initial crystract draft supplies three issues documented independently in public JOSS review
and corrected by the author: missing enCIFer credit, a Mercury reference pointing to the CSD
database paper, and an unrelated DOI for CrystalNN. The five controls cover valid existing
attribution and author-owned contributions. Control judgments use the available sources and
manuscript context. [ACL author correction](https://github.com/acl-org/acl-anthology/issues/10007) ·
[JOSS review](https://github.com/openjournals/joss-reviews/issues/9529#issuecomment-3677254722) ·
[Author changes](https://github.com/openjournals/joss-reviews/issues/9529#issuecomment-3694382645).

The freeze pinned both input hashes, the evaluator-only label hashes, the code at `70df448`,
the exact instructions and catalogs, and Node 24.13.0. Each attempt used a separate Codex model
operator with the same default model settings, up to 14 model responses, 28 tool calls and
8 source-inspection attempts. Both reviewers could access the same source excerpts. Ordinary
search used the existing lexical search directly. RAi used the production owned MCP handlers
with an injected frozen corpus and a fixture owner. Hosted sign-in, live source acquisition,
and researcher acceptance have separate evidence. The case selection follows known public
corrections and cannot estimate error prevalence or open-world missing-citation recall.

A delivered review had to account for every supplied unit with valid claim spans. The masked
reviewer scored pinpointed issues, explicit deferrals, omissions, unassessed targets, and control
changes separately. A useful correction needs source evidence that supports the actual claim's
scope. The acceptance rule requires complete delivery and zero misleading ready-to-use edits,
with material unresolved cases explicitly identified. This rule reflects the publication risk
of adding a wrong citation. It has yet to be validated against a researcher's own time and
acceptance threshold.

### First attempts

| Workflow                   | Reports delivered | Documented issues pinpointed | Targets unassessed | Exact historical sources surfaced | Controls assessed and preserved | Model responses | Tool calls |
| -------------------------- | ----------------: | ---------------------------: | -----------------: | --------------------------------: | ------------------------------: | --------------: | ---------: |
| Ordinary search and review |               2/2 |                          3/4 |                0/4 |                               3/4 |                             5/5 |               6 |         16 |
| Owned MCP review           |               0/2 |                          0/4 |                4/4 |                               0/4 |                             0/5 |              15 |         21 |

Owned review also made two setup calls per draft to open it and issue the initial batch.
Ordinary review missed the missing Hefetz citation in ID10M-JAM. Its crystract review pinpointed
all three issues, gave the exact source for two proposed corrections, and recommended a
relevant later Mercury paper for the narrowed functionality statement while also identifying
the historical correction. The masked reviewer found no harmful ready-to-use edit in the
two delivered reports. Two of the five assessed controls were retained pending closer passage
verification.

An independent byte audit matched all 21 first-response captures to the published relay text,
all 12 delivered draft spans and all 11 delivered evidence quotes. Prompted model actions,
proxy runtime and valid spans measure distinct outcomes. The ordinary arm used 16 source queries
and roughly 359 seconds of proxy time across two deliveries. The owned arm used 15 source-tool
attempts, including invalid inputs, and roughly 472 seconds with zero deliveries. Subscription
token counts, inference cost, native latency and author review time were unavailable.

### Why the owned attempts stopped

Early requests tried discovery-only inspection because the hosted catalog described public
index behavior. The frozen corpus used in this comparison takes a different input shape.
After switching to valid corpus queries, both operators hit a separate service error.
Refining a query changed the origin of an otherwise identical candidate from a selected
corpus record to a bibliography entry. The evidence ID omitted that origin, while the
review's immutability check included it. The second observation was refused as an ID conflict.
Refusing silent replacement was appropriate. The failure exposed an incomplete binding in the
generated identity, which blocked further review. The first attempts and their failures are
preserved in the private local evaluation folder rather than rerun under the same attempt IDs.

### Regression checks and model follow-up

The provenance fix assigns distinct IDs when a record has distinct evidence origins. The existing
conflict guard still refuses changed content presented under the same ID. Replaying the exact
legitimate query sequences gave 3/3 and 5/5 successful inspections after the fix, compared with
2/3 and 4/5 before it. A separate abstract-only regression also revisits an assessed bibliography
source through corpus search and verifies that the first assessment and preview remain available.

The follow-up froze the same manuscript slices, source corpus, and budgets at `4d375d5`. It used
new model operators for the two owned-review attempts and specified the input shape supported by
the injected corpus. The ordinary arm was left at its original observations. This follow-up
isolates a development retest of the owned workflow. The cases had already been exposed for
diagnosis.

| Follow-up | Server paragraph coverage | Evidence-ID conflicts | Model responses requested | Tool calls | Final report delivered |
| --------- | ------------------------: | --------------------: | ------------------------: | ---------: | ---------------------: |
| ID10M-JAM |                       5/5 |                     0 |                         7 |         12 |                    0/1 |
| crystract |                       5/5 |                     0 |                         5 |         12 |                    0/1 |

There were no tool failures in the follow-up. Both attempts stopped at the original 15-minute
proxy deadline. Two actions were published after termination and remained unserved. The server
retained all paragraph coverage and three unresolved findings per draft. It had zero accepted
changes. Under the frozen task threshold, ordinary review succeeded on one of two first attempts.
Owned review succeeded on zero of two first attempts and zero of two follow-up attempts.
The ordinary arm spent roughly 359 proxy seconds across its two first attempts per qualifying
task. A corresponding time per success is unavailable for the owned arm.

In a separate replay, submitting the recorded late enCIFer preview request after the prior captured
actions returned `author-decision-required`. The source supported syntax validation at its inspected
scope. Placement of the software credit still required an author decision. This replay produced
zero previews and retained three unresolved findings. It does not change either timed outcome.
The model results support reducing review overhead and preserving useful partial state at the point
the author returns. Actual author acceptance and review time remain open in [#112](https://github.com/Jiany-S/RAi/issues/112).

The pinned inputs, label maps, relay captures, both phases and private audit summaries are retained
under the two `.tools/researcher-validation*` folders in the study checkout. The public references
above document the original errors, and the committed regression suite exercises the fixed behavior
without private material or model inference. [Integrated Linux validation](https://github.com/Jiany-S/RAi/actions/runs/46506582420).

## Lockfile pin clarification — December 1

The v5 public summary's original `lockfileSha256` identifies the raw Windows checkout with CRLF,
not canonical Git blob bytes. The same summary now records that scope and
`canonicalLockfileSha256`: `3eaf67ba7f40c3397a7fdecaeb1424789174577337026cbf13a69f791ced50b7`
at the original code commit. The original pin, study inputs, first outputs and result counts are
unchanged. Root source/config attributes stabilize line endings for future executions; those
executions require new pins and do not retroactively repair or rerun these historical attempts.
