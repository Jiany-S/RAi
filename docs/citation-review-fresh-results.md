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
