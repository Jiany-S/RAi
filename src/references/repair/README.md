# Misplaced-citation swap (RC-30 / #105)

`rankSwapCandidates({sentence,current,candidates})` is the pure BM25-only baseline.
`proposeCitationSwap(input, currentSupport, judge, options)` judges the top five
alternatives with the existing RC-29 judge and proposes the highest BM25-ranked
candidate with a fully supported answer. It returns the BM25-only key and all
attempted judgments so an evaluator can compare the two approaches directly.

Only entries in the current bibliography are eligible; the current key is
excluded. Ambiguous alternative keys are refused. Ranking uses title and available
abstract, Unicode word tokens, standard BM25 with k1=1.2 and b=0.75, and key-order
ties. These parameters and shortlist size are fixed before quality evaluation.
The caller supplies corroborated index metadata; retrieval candidates alone do
not establish identity. Returned source text and model explanations stay untrusted.

A swap starts only after an unsupported judgment bound to the exact current
sentence and abstract. Stale current/candidate evidence is refused. Partial
support, insufficient evidence, missing abstracts and provider failures never
count as supported candidates. Candidate calls are sequential and share the
caller-supplied paper judge/ledger. Exhaustion stops further calls. Existing
supported evidence may still yield a proposal if a later call exhausts the cap.

The module returns an advisory `replace-key` proposal, never an accepted verdict
or an edit. A caller must bind the original citation location and retain evidence
before asking a human to accept a patch. It does not remove the old entry.

Bounds: 1,000 input candidates, 4 MiB serialized input, five judge attempts,
300-second total deadline (1–600,000 ms override), plus the judge's own bounds.
Timeout/cancellation also bounds an uncooperative injected judge. No credentials,
filesystem, HTTP, TeX or new budget are created here.

Offline fixtures exercise ranking, deterministic ties, same-file filtering,
shortlist bounds, supportive alternatives, abstention, stale evidence, budget
exhaustion, input limits and cancellation. They are synthetic engineering tests.
The E3 development top-1 comparison against BM25-only remains pending the funded
RC-29 evaluation; no repair-quality rate is invented and no held-out data is used.

| Failure boundary                            | Result                                           |
| ------------------------------------------- | ------------------------------------------------ |
| Different bibliography / current key        | Excluded before ranking                          |
| Ambiguous keys / excessive input            | Refused before inference                         |
| Unsupported judgment absent or stale        | No swap                                          |
| No supported alternative / exhausted budget | No swap unless earlier supported evidence exists |
| Cancellation / timeout / thrown judge error | Explicit no-swap reason; no source edit          |
