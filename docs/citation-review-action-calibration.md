# Scoped citation action development

This branch experiment tests whether RAi can turn evidence already delivered into
a useful citation placement without implying that the source supports the entire
claim. **It has not established an overall quality advantage.** The first six
attempts failed their completion gate: four passed the full mechanical audit. A
separate, bounded replication also failed: five of six passed. Neither result is
replaced by a later run.

## Why this experiment

In the earlier MODULO comparison, both reviewers read the same PySPOD description
before making their decisions. Ordinary proposed a citation explicitly limited to
the Towne formulation's stationary-data and harmonic-mode properties. RAi recognized
that evidence but stopped at seeking more evidence. It never attempted an automatic
preview for this technical claim, so an actual formatter rejection did not cause
the missed recommendation. The source did not establish the Sieber formulation,
quasi-harmonic wording, or support for the compound assertion as a whole.

The candidate adds one general clarification to RAi's existing tool instructions:
an automatic preview's eligibility is separate from a useful, unapproved manual
citation recommendation. An appropriate inspected source can justify an explicitly
qualified placement for a demonstrated component while the original parent claim
remains partial. No new tool, source grant, model pass, support override or default
host behavior was added. The tested note remains experimental.

This hypothesis uses fine citation scope as a design lead from
[ALiiCE](https://aclanthology.org/2025.naacl-long.23/), separates attribution from
preserving the author's text as in [RARR](https://aclanthology.org/2023.acl-long.910/),
and keeps citation quality distinct from factual correctness as in
[ALCE](https://aclanthology.org/2023.emnlp-main.398/). Those generated-answer studies
do not establish citation necessity in researcher manuscripts or validate this change.

## First frozen development comparison

MODULO and lintsampler were already exposed in the preceding branch study. This
experiment requested six new isolated `gpt-6.2-sol/xhigh` subscription-proxy reviews:
ordinary file tools (A), unchanged RAi (R), and those same RAi tools with the note
(C). All received identical manuscript sections, selected source text, competent
common review instructions, and budgets. R and C had identical catalogs and packets
apart from the note and nondeterministic handles. Two new condition-masked
`gpt-6.2-sol/max` judges assessed each three-report packet.

| Exposed family | Ordinary A                                | Unchanged RAi R                                                     | Note C                                        |
| -------------- | ----------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------- |
| MODULO         | Valid report; utility 1                   | Valid report and recorded coverage; utility 1                       | Valid report and recorded coverage; utility 2 |
| lintsampler    | Invalid final action; no delivered report | Displayed report utility 1; **zero recorded paragraph assessments** | Valid report and recorded coverage; utility 2 |

Both judges agreed on these utility labels and preferences. Utility is ordinal,
not accuracy. On MODULO, C supplied the qualified technical placement in addition
to the two software examples: three useful obligations versus two in A and R. On
lintsampler, both completed reports found the same two MCMC software examples;
C's insertion explicitly named them as examples. R's bare grouped citation left
its limited purpose in the report rather than at the insertion.

The lintsampler ordinary action had shifted fields from a positional report
constructor. Its original bytes and `invalid-action` outcome remain. It cannot
establish semantic inferiority or count as a quality win for C. R's displayed
report covered the seven issued units but never persisted its required assessment.
That is a product coverage failure, separate from its report's semantic quality.

Both judges counted zero serious unsupported citations or unnecessary mandatory
tasks. These are provisional model assessments, not measured human false-alarm
rates. C requested a source for an illustrative Box–Muller example while R retained
it; its necessity remains an editorial ambiguity. One MODULO judge also questioned
all arms' silence on applicability to any high-dimensional dataset given a
stationarity condition. Computability and validity of interpretation may differ;
this disputed observation was not converted into new gold or a changed score.

## Accounting and decision

All 20 dispatched action responses were captured unchanged before validation.
The audit passed four of six attempts, with no frozen-code drift. Exact spans,
acknowledged quotes and recorded coverage are mechanical checks; they do not prove
semantic completeness or citation necessity. Review-time source HTTP requests
were zero because every arm used the same retained permitted snapshots.

| Both exposed families                      | A   | R   | C   |
| ------------------------------------------ | --- | --- | --- |
| Captured model action responses            | 6   | 8   | 6   |
| Application calls, including initial setup | 8   | 15  | 13  |
| Logical source operations                  | 8   | 8   | 7   |
| Separate MCP catalog listings              | 0   | 2   | 2   |
| Fully valid first attempts                 | 1/2 | 1/2 | 2/2 |

These counters do not establish token, dollar, latency or researcher-time savings.
Exact served revision, internal inference, tokens and subscription dollar cost
were unavailable. No project paid model API calls were made. This is an ordinary
file-tool proxy, not a native ChatGPT product comparison, and an uncited-section
simulation, not natural missing-citation recall or whole-paper completeness.

The original gate required all six valid attempts and therefore **failed** despite
the narrow semantic signal. The candidate is not promoted. Historical ordinary
reviews already achieved the qualified Towne placement, so one exposed recovery
cannot establish an intrinsic capability advantage.

## Bounded replication and reaction

One new six-attempt exposed replication supplied neutral, identical named-field
assembly and coverage-compliance guidance to all arms. Candidate words, semantic
instructions, sources, schemas and limits stayed fixed. Both new masked judges
again preferred C's qualified Towne placement on MODULO: utility 2 versus 1 for A
and R. All three lintsampler reports tied at utility 2. The narrow semantic lead
therefore repeated on an exposed example, with no demonstrated fresh-paper gain.

Five of six attempts passed the full mechanical audit. This time C displayed its
lintsampler report but omitted the separate persisted paragraph assessment. The
replication gate **failed**. The original ordinary formatting failure, original
R coverage omission, and replication C coverage omission all remain. More prompt
reminders did not make the duplicated write reliable. There is no third C retry
and the note is not promoted as a validated quality improvement.

Across the two families the replication used 5/11/5 model action responses,
8/24/10 application calls including setup, and 8/13/5 logical source operations
for A/R/C. Separate catalog listings were 0/2/2. These counters are not total
infrastructure calls, HTTP, tokens, dollars, or researcher time.

The next mechanism is a separately named local prototype: validate one canonical
structured report and deterministically record its coverage index through the
existing review service. Full semantic judgments, partial parents, quotes and
manual proposals remain in the original report. It adds no approval or automatic
edit. Both ordinary and prototype reviewers receive the same strong portable
semantic instructions. This is a new engineering hypothesis, not a passing
replication of C or a default hosted catalog change.

Its first two native reviews were rejected by a common controller integration
error after the models finished: the new shared text-position helper was treated
as a source reply. Those first outcomes and the two stopped slots remain a failed
development run. A corrected, separately frozen comparison passed its four
development attempts and proceeded to two newly enrolled paper families. Both
judges tied both fresh pairs; the third slot stayed missing, so the quality gate
failed. Lower fresh input-token counts are a descriptive efficiency lead, while
development costs moved in the opposite direction. The complete
[single-report results](citation-review-single-report-results.md) retain all first
failures, counts and limits. A tie does not meet the requested quality advantage.

Original private records are retained under `.tools/citation-action-research/`:
`development/freeze.json`, `development/audit.json`, `development/results.json`,
all first responses, actual tool deliveries and masked judgments. Raw source text,
transcripts and evaluator-only mappings are not redistributed in this public report.
Independent researcher necessity labels and genuine acceptance remain unmeasured.
