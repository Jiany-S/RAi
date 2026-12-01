# Uncited-draft workflow branch

This December 1 experiment lives on `codex/uncited-draft-workflow`. It extends the existing
missing-citation journey for a supported LaTeX project with an empty selected bibliography.
The charter, hosted catalogs and owned-source integration responsibilities remain unchanged.
Citation-quality superiority over competent ordinary GPT remains an empirical requirement;
an evidence interface or a correct export cannot establish it.

**Result: the software journey works, but the fresh quality comparison failed.** Both masked
judges preferred ordinary on MODULO and tied on lintsampler. RAi used more actions and calls.
Keep the branch experimental. [Derived counts, judgments and hashes](evidence/citation-builder-branch.json).

## Implemented journey

1. Open the selected `.tex` sources and a referenced empty `.bib`, with an explicitly confirmed
   citation format and permitted selected-source snapshot.
2. Assess every issued paragraph, including legitimate no-citation-needed text. The host reasons;
   RAi does not run a hidden model or ask for a model API key.
3. Inspect source text, record the exact claim and quote-based support assessment, and preview
   an appropriate citation. The existing panel shows the claim, surrounding prose, citation
   reason, identified source, inspected passage/locator, support qualifications and proposed edits.
4. The separate operator accepts or rejects the proposal. Unaccepted suggestions remain outside
   the exported changes. Partial support and ambiguous attribution can require manual review.
5. Export the original sources, report and complete accepted `proposedSources` map. Reusing the
   accepted proposal as a new draft invalidates previous coverage, evidence and previews.

New generic citation keys depend on the verified identifier set, with explicit source versions,
so two claims can share one new bibliography entry while keeping separate evidence artifacts.
Canonical DOI/arXiv fields prevent false conflicts from case or wrapper differences. Distinct
metadata under the same key still blocks a conflicting second approval. Different identifier
sets are not asserted to be globally deduplicated aliases.

Generic previews now support exact fully supported clauses at commas, semicolons and colons.
They preserve the adjacent text and cannot promote partial compound support. Literal math,
macro/group/optional-argument boundaries, ambiguity and stale evidence retain their guards.
This is bounded syntax handling, not a general TeX parser. The frozen Fairmeta profile remains
sentence-only and retains its original key behavior.

## Reproduce the engineering walkthrough

Use Node 24+ and pinned pnpm 10.32.1 in this branch's checkout:

```powershell
pnpm review:ui --uncited-fixture
```

Open the printed loopback URL, select the fixture session, inspect its source and proposed
new entry, accept it and download the reviewed JSON proposal. Its `proposedSources` contains
the complete proposed `.tex` and `.bib` contents. The fixture is synthetic and offline; these
clicks do not measure researcher acceptance. A real selected corpus uses the existing
`--source-snapshot=... --citation-command=cite` configuration instead of fixture mode.

The owned PostgreSQL/HTTP MCP/browser-decision regression starts with an empty bibliography,
accepts three claim placements backed by two fixture works, preserves an original-work control
and an unresolved gap, checks partial exports, restarts, and reimports the exact exported bytes
while rejecting stale approvals. The exported sources compile through LaTeX/BibTeX with two
entries and no unresolved citation warning. A separate actual CLI/HTTP panel rehearsal checks
empty-before-acceptance, export and reset on application. No host TeX execution was added.

## Comparison and evidence limits

The study uses newly selected JOSS paper sections transcribed into uncited-draft simulations.
Original citation markers and reference lists are evaluator-only; removal is not necessity gold.
The same permitted raw source text and metadata are available to both reviewers. Ordinary gets
literal/regex file search and reads; RAi gets the actual local review MCP tools and existing
source index/evidence/preview path. Both receive competent instructions about original work,
quantifiers, metrics/denominators, appropriate credit and partial support.

Requested reviewers are isolated `gpt-6.2-sol/xhigh` subscription operators. This is a local
same-model file-tool proxy comparison, not native ChatGPT, open-web acquisition, a researcher
pilot or a same-tools guidance-only contrast. Exact serving revision, hidden inference, tokens
and subscription dollars are unknown. Project paid model API calls are zero.

Enrollment was frozen to the first 25 DOI-sorted October 2024 JOSS candidates, conditional on
two fresh accessible JOSS cited-source works and suitable contiguous prose. It produced one
development family and two validation families; the third planned validation slot remains
missing. Twenty-one captured enrollment HTTP attempts are common preparation, separate from
the zero in-run source HTTP requests. Preliminary web-tool checks outside enrollment have no
observable underlying HTTP count and are not included in that capture total.

The development first outputs remain on code snapshot `c196ec7`: ordinary finished with three
captured actions and six tool calls; RAi finished with six actions and twelve tool calls plus
two deterministic setup calls. Both supplied complete issued-unit coverage and exact final
claim/quote bindings. There were no helper read acknowledgments in that first setup, so its
source windows are described as offered. No independent quality score or win is claimed.
It exposed a supported clause that could not get a sentence-end preview, motivating the
bounded generic clause change before validation.

Final validation code is `59f75c6`. Before new inference, it freezes the amended controller,
complete operator setup, input/source hashes, common instructions, limits, rubric and judges.
Measurement separates dispatched requests, captured first responses, logical source queries,
materialized windows/bytes, snapshot cache/resolver operations and MCP catalog listings.
Read-range acknowledgments and exact paragraph/claim/receipt audits precede scoring. They
establish delivery and provenance, not semantic completeness. Original first bytes, partials,
timeouts and missing slots remain. Neither retry nor a subsequent repair replaces a first run.

Two independent condition-masked model judges assess each validation pair using the complete
draft/corpus and the actual acknowledged evidence. Original placement recovery is not their
gold standard. Style can reveal a condition; these are provisional model judgments, not expert
annotations. The predefined quality gate needs two wins, zero losses, no added serious or
unnecessary citation burden and adequate useful families under both judges across all three
planned slots. The missing slot blocks a superiority claim. Equal quality or fewer calls alone
does not satisfy the user's quality requirement.

## Shared failures still being investigated

The historical dynesty repairs dropped the delivered effective-sample-size-per-likelihood-call
denominator. Both new prompts preserve metrics and conditions. The old emcee performance
example was in the corpus but absent from both final dispatches; later ordinary review found it
too, so that repair is not an exclusive RAi advantage. XRTpy and CoastSeg retained honest source
access limits rather than demonstrated shared false verdicts.

One next unvalidated lead is a claim-local reference follow-up only when an inspected passage
explicitly credits the relevant result to an unambiguous already authorized work and direct
credit matters. It must preserve legitimate synthesis and unavailable-source controls. This
branch does not implement a competing source engine or expand a live grant. The previously
failed shelf, automatic literal-query and section-map defaults stay retired.

## Fresh validation result

All four enrolled first reviews finished with partial reports; the two missing-family arm slots
remain `missing-enrollment`. Both judges produced valid first judgments and agreed on the
winner and ordinal utilities for each enrolled pair.

| Family                                             | Ordinary utility | RAi utility | Both judges' verdict | Captured actions ordinary / RAi | Logical source operations ordinary / RAi |
| -------------------------------------------------- | ---------------- | ----------- | -------------------- | ------------------------------- | ---------------------------------------- |
| [MODULO](https://doi.org/10.21105/joss.06753)      | 2                | 1           | Ordinary better      | 3 / 5                           | 6 / 7                                    |
| [lintsampler](https://doi.org/10.21105/joss.06906) | 2                | 2           | Tie                  | 3 / 6                           | 3 / 5                                    |
| Third planned family                               | No attempt       | No attempt  | Missing; retained    | 0 / 0                           | 0 / 0                                    |

The ordinal sums are 4 versus 3, not accuracy percentages. Each judge recorded zero serious
unsupported citations and zero unnecessary mandatory citation tasks in both arms. These are
model assessments, not human false-alarm rates. The gate fails from zero RAi wins, one loss and
the missing family. No quality or efficiency advantage was established.

| Resource across the two enrolled pairs                              | Ordinary | RAi     |
| ------------------------------------------------------------------- | -------- | ------- |
| Dispatched requests / captured first actions                        | 6 / 6    | 11 / 11 |
| Model-selected review/source tool calls                             | 9        | 20      |
| Deterministic initial open/batch calls                              | 0        | 4       |
| Total application tool calls, including setup                       | 9        | 24      |
| MCP catalog listings, reported separately                           | 0        | 2       |
| Logical source query/read operations                                | 9        | 12      |
| Materialized source windows, including repeats/internal projections | 12       | 27      |
| Materialized source text bytes                                      | 26,736   | 64,815  |
| Snapshot cache reads / resolver calls                               | 0 / 0    | 6 / 0   |
| In-run source HTTP requests                                         | 0        | 0       |

The relay's internal operator file/tool activity and model inference are not native product
actions. These observable counters do not measure total internal tokens, dollars, author time
or latency. An index projection is not another discovered fact or a new inspected publication.

Mechanical audits passed for all four enrolled reviews: all 30 issued paragraph units accounted
for, 69 unchanged manuscript assertion spans and 31 exact source quotes bound to acknowledged
receipts. All 17 captured first action envelopes remain unchanged. The planned audit correctly
fails overall because its third family is missing. Assertion completeness and semantic support
are separate from these literal checks.

### What the case comparison shows

In MODULO both reviewers read and cited the PyDMD/PySPOD software examples. Both also received
the PySPOD passage describing stationary data and time-harmonic single-frequency modes. Ordinary
proposed a parenthetical citation explicitly scoped to the Towne formulation, leaving the Sieber
part unverified. RAi recognized the same support but ended with `seek-evidence` and no placement.
This is a lost opportunity to turn already available partial evidence into a bounded useful
proposal. It does not require another search. One pair cannot identify whether tool framing,
claim grouping or sampling variability caused the difference.

For lintsampler both proposed the same two Python MCMC examples for one implementation claim,
preserved the authors' own software descriptions and conditional comparison, and left NumPy,
SciPy and Box-Muller references outside the selected corpus. Neither judge identified a shared
material error. These remaining access limits should not be relabeled as demonstrated failures.

The fresh RAi lintsampler run produced two alternative previews for one claim. A separate
scripted operator exercise accepted one and correctly refused a second acceptance for that same
claim. The resulting actual-source `.tex`/`.bib` compiled with one linked entry and no unresolved
citation warning. This proves export compatibility, not author approval or a new quality result.
The exposed MITgcm development proposal also successfully replayed through the new clause
preview with real permitted source text and zero new model inference; its original first review
remains unchanged.

### Decision and next falsifiable question

Retain the branch's demonstrated mechanics without promoting its workflow as a quality winner.
The next development question is whether evidence that already supports a material part can
consistently become an explicitly scoped citation proposal while preserving the original whole
claim's unresolved parts. A manual-formatting limit must not be confused with absence of useful
support. Test that on exposed failures first, including legitimate secondary credit and controls
where partial evidence does not justify a new citation. Avoid another mandatory critique pass or
automatic source hop before this has evidence. New validation must use new paper families and
an unchanged competent baseline; the three selected targets and six selected source works are
now exposed. Independent researcher labels and actual author acceptance remain open work.

## Final verification

Full `pnpm verify` passed on final implementation snapshot `59f75c6`: 2,257 unit/e2e/security/
failure tests, 100 PostgreSQL integration tests and 22 Python tests, **2,379 total**, plus offline
evaluations, build, Docker runtime and the retained legacy rehearsal. `pnpm format` passed;
the report/data additions have separate formatting and consistency checks.

The first broad run had one existing Windows legacy-process startup timeout with 2,241 passing
tests. Its log is retained; the isolated three-test startup recheck and the subsequent full run
passed. No timeout was relabeled, and no test threshold was weakened. Synthetic tests and source
compilation establish engineering behavior; the negative model-quality result remains negative.
