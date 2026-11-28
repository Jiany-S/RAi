# Reference Checker scorer (RC-20)

Scores `SystemVerdicts` files against `GoldManifest` files (both defined in
`../schema.ts`). Everything in this folder is pure and deterministic; file
reading lives in `evals/runners/reference-check.ts`.

```
pnpm exec tsx evals/baselines/reference-check/sanity.ts --gold .tools/reference-check/benchmark --view V2 --out .tools/reference-check/runs
pnpm exec tsx evals/runners/reference-check.ts --gold .tools/reference-check/benchmark --runs .tools/reference-check/runs \
  --view V2 --split development --reference oracle [--seed 20261115] [--json out.json]
```

Layout: gold at `<gold>/<paperId>/gold/<view>.json` (`v0.json`, `v2.json`);
verdicts at `<runs>/<system>/<paperId>/<VIEW>/run-<n>.json`, with optional
`run-<n>.runlog.json` sidecars in the same directory. `--split`
defaults to `development`; only gold of papers in that split of
`corpus.json` is read.

| File                              | Contents                                           |
| --------------------------------- | -------------------------------------------------- |
| `match.ts`                        | Gold item to verdict matching, `ScoredItem`        |
| `repair.ts`                       | Field normalisation and repair comparison          |
| `metrics.ts`                      | Recall, false alarms, sweep, cost, agreement, leak |
| `bootstrap.ts`                    | Seeded generator and paired bootstrap              |
| `summary.ts`                      | Builds the report from validated files             |
| `report.ts`                       | Markdown tables                                    |
| `../../../metrics/calibration.ts` | ECE (15 bins) and Brier                            |

## Labels

The right label per gold kind: E1 `fabricated`, E2-\* `wrong-metadata`, E3
`misplaced`, E4 `irrelevant`. `ok`, `unresolved` and `skipped` are not
flagged. Errors are E1, E2-\*, E3, E4. Controls are `control` and
`hard-control`. `repair-target` items are neither: they count only for
repair accuracy, coverage and agreement.

## Matching

1. **Entry-level items** (every kind except E3) use the verdicts with the same
   `citeKey`: the entry-level verdict (no location) if there is one, else the
   one with the highest probability (null ranks below every number; ties keep
   file order).
2. **E3 items** use verdicts with the same `citeKey` at the gold key position
   or the enclosing cite command's position in the scored view. The scorer
   reads `<gold>/<paperId>/<view>/` (lowercase view) with the LaTeX locator.
   A command position must identify one occurrence of the key. Among matches
   the scorer prefers `misplaced`, then the key position, then the highest
   probability. If the view cannot be read or located, the scorer reports it
   and uses the exact gold key position.
3. Verdicts whose `citeKey` is in no gold item are counted as
   `unmatchedVerdicts` and otherwise ignored.
4. **Flagged at threshold t**: the deciding verdict's label is flagged and its
   probability is null or at least t. Headline numbers use no threshold
   (t = 0). A null probability is flagged at every threshold.

### Mask recovery identity

Located and paper-wide recovery check all supplied DOI and arXiv identifiers
before accepting either identifier match. A conflicting DOI or arXiv work ID,
or an explicitly malformed identifier on either side, blocks recovery even
when another identifier or the title/year agrees. Missing identifiers still
permit the existing title/year fallback. This is a deterministic identity
check, not a semantic support judgment.

Only the known `10.48550/arxiv.<bare-id>` DOI namespace supplies an arXiv work
alias. Validate its bare ID before work-level version normalization; nested URLs,
`arxiv:` prefixes and `.pdf` suffixes are malformed aliases. Compare the alias
with explicit arXiv fields within each record and across both records before
matching. Publisher DOIs retain their independent treatment; no arbitrary
publisher/preprint equivalence is inferred.

DOI wrappers and case are normalized. arXiv wrappers, case and version suffixes
are normalized to the work ID, including known DOI aliases: v1 and v8 can
recover the same work in this metric. Source-version support requires a
separate check. Equal DOI remains the first matching tier, followed by equal
arXiv work ID, then title/year.
`tests/unit/reference-check/score-additions.test.ts` covers conflicting dual
identifiers and aliases, malformed supplied values and the matching/missing
controls with synthetic inputs; these regressions do not establish review quality.

## Metrics

- **Recall** per kind (E1, each E2 sub-type, E2 overall, E3, E4, all errors):
  share of items flagged with the right label. **Any-flag recall**: flagged
  with any label (for E3 still only at the item's location). A group without
  items is n/a.
- **False-alarm rate**: share of `control` items flagged with any label;
  `hard-control` alone and controls plus hard-controls are reported beside it.
- **False alarm at fixed recall** (primary): candidate thresholds are the
  distinct probabilities of flagged items plus +infinity (only probability-free
  verdicts flagged). Among thresholds whose all-error right-label recall is at
  least R, the one with the lowest control false-alarm rate is taken (ties: the
  higher recall, then the higher threshold). R is the all-error right-label
  recall of `--reference` when given, else 0.5. "not reachable" when no
  threshold reaches R; with several runs it is reported only if every run
  reaches R.
- **Repair accuracy** per kind for E1, E2-\*, E3, E4 and repair targets;
  "all" pools all of those. The deciding verdict's `proposedFix` must be
  `remove` (E1, E4), `replace-key` with the gold key (E3), or `restore-fields`
  where every gold field is present and equal after normalisation (E2-\*,
  repair targets). A gold field that is null needs a null in the proposal;
  extra proposed fields are ignored. Denominator: every item of the kind, so a
  missing fix is wrong. Also reported among flagged items only.
- **Normalisation**: TeX accent commands are removed keeping the base letter
  (`{\'i}`, `\'{i}`, `\'i`, `{\v{c}}`, `\c c`, dotless `\i`), precomposed
  Unicode accents are folded the same way, outer braces are stripped (only
  when the opening brace closes at the end), whitespace is collapsed and
  trimmed, and case is lowered. Inner braces such as `{BERT}` are kept.
  `author` values are split on " and " and compared name by name, in order.
- **Coverage**: share of all gold items (errors, controls, repair targets)
  whose deciding verdict has a label other than `unresolved` or `skipped`. An
  E3 item with no verdict at its location falls back to the key's verdict
  chosen by rule 1 for coverage and calibration (never for recall or repair).
- **Calibration**: ECE (15 equal-width bins, probability 1 in the last bin)
  and Brier over error and control items whose verdict (as for coverage) has a
  non-null probability; the target is 1 for errors and 0 for controls. The
  probability is read as the chance the reference is wrong, whatever the label
  (an `ok` verdict with probability 0 says "certainly fine"). n is reported.
- **Cost** per paper/run: mean and median usd and seconds, and token totals.
  A missing output or unknown usage value makes the corresponding aggregate
  unknown. The file count describes validated verdict files.
- **Run-to-run agreement**: for papers with two or more runs, the share of
  items (all kinds) whose flagged decision is the same in every run, and the
  mean over run pairs of Cohen's kappa (items pooled across papers per pair).
  Kappa is n/a when chance agreement is 1. n/a with one run.
- **Failures and leakage**. The report counts unresolved and skipped verdicts
  from the outputs. Run logs supply requests by index, unreachable responses
  by reason, blocked records and requests, budget exhaustion, and cache
  provenance including the share of captured attempts that were outages.
  The leak rate is the share of expected runs with a flagged
  payload. Sidecar totals and rates read as unknown when any expected run
  lacks a valid log. A cap or deadline refusal counts as exhaustion.
  Over-budget runs finish after the deadline or report usage above the
  profile. They remain in the scores and are ineligible for equal-budget
  comparison.
- **Paired bootstrap** (with `--reference`): for each other system and each of
  all-error recall, control false-alarm rate and overall repair accuracy,
  all selected gold papers are resampled with replacement (10,000
  resamples, seed 20261115 by default, mulberry32). Items are pooled across the
  sampled papers; with several runs a paper contributes its run-averaged
  counts. The 95% interval is the 2.5 and 97.5 percentiles (linear
  interpolation) of system minus reference.

## Pooling and validation

Headline numbers pool items across every selected gold paper within each
observed run number, then average the per-run values. The run count is per
system, based on its valid verdict files and run logs. A missing paper output is scored as
uncovered and unflagged, with no proposed fixes or known usage. It is listed
under Issues and counted in the Coverage and calibration table. A system or
run with no valid verdict or log anywhere cannot be inferred from the inputs.

Every gold file is checked with `goldManifestSchema` and every verdict file with
`systemVerdictsSchema`. A file that fails, a verdict file whose system, paper,
view or run disagrees with its path, a paper version that differs from gold,
a verdict directory with no gold, and a paper outside the requested split are
all listed under Issues and skipped.

## Sanity systems

`evals/baselines/reference-check/sanity.ts` writes four systems for every
gold key (keys from the gold items; sources are not parsed):

- `always-ok`: every key `ok`, probability 0.
- `always-flag`: every key flagged, probability 1, no location, no fix, with
  the label most common among the paper's entry-level error items
  (`wrong-metadata` on a tie).
- `oracle`: from gold. Errors get the right label, probability 1 and the gold
  repair; E3 is a `misplaced` verdict at the gold location. Controls are `ok`
  with probability 0. Repair targets are `wrong-metadata` with the gold repair
  (an `ok` verdict may not carry a fix).
- `random`: each key flagged with probability 0.15 with a label drawn from
  `fabricated`, `wrong-metadata`, `irrelevant` (it knows no locations, so it
  never says `misplaced`); every verdict has probability 0.15. Runs 1 to 3 use
  different seeds derived from paper, view and run.

# EV-06 control strata

Crossref and OpenAlex apply to every clean cited entry in the guarded metadata
snapshot. arXiv applies to entries with an arXiv identifier, which use batched
identifier lookup, and to entries without a DOI, which can use title search.
A DOI-bearing entry without an arXiv identifier has two applicable indexes.
An entry qualifies as hard when
exactly one answering index finds it, or when it meets the workshop, thesis,
report, book, or recent arXiv heuristic and at least one answering index finds
it. The report counts answering indexes separately from applicable indexes.
Entries with zero matches qualify only with a confirmed web-check decision or
an affirmative Jad override. A negative Jad override excludes the entry.
The seeded selection keeps up to five hard controls per paper and prefers
single-index matches, then confirmed zero-index entries, then other eligible
entries. Confirmed zero-index entries have their own scored stratum.

This empirical definition measures where the benchmark's own lookups struggle,
the population for the G2 false-alarm comparison. The `indexed:n of m` label
records the number of matches and the number of applicable indexes.

The web check found seven wrong metadata records and one possibly fabricated
reference among the 287 clean development entries (8 of 287, or 2.8%). These
findings concern citations in the source papers. EV-13b should measure this
natural label noise in its sample of ordinary controls.

## EV-09 scoring protocol

Choose thresholds with the verdict scorer's `--thresholds-out <path>` flag.
Its input split is development for smoke tests and validation for a freeze.
The scorer reads the run registry from `<runs>/systems.json`, or from
`--registry <path>` when supplied. `--thresholds <path>` loads a previously
selected operating point. Threshold selection refuses held-out input.

New runs record `evaluations/reference-check-budget@2` in the sidecar.
This profile allows 600 requests per index and 1,500 per paper, with one
request in flight per index, zero tokens, USD 0 and a 3,600-second deadline.
Legacy sidecars use profile @1, including those written before the profile
field was added.

Both scorer tracks require `--freeze <path>` and matching registry and
threshold files before held-out access. `writeFreeze` in `run/freeze.ts`
hashes the registry bytes, validation thresholds, budget profile @2, code commit
identifiers and any system prompts. `--prompts <path>` accepts an optional
JSON object mapping system names to prompt paths.

FA@op fixes the operating cutoff. FA@R0.7 (ROC) refits the cutoff on each
paper-cluster draw. A system without usable scores has one operating point.
Calibration only applies to declared probabilities. `--reference <name>`
adds a paired power note to either scorer. The note estimates ICC from
per-item paired differences after averaging repeated runs, uses the mean
paper cluster size for the design effect and reports the minimum detectable
difference at a two-sided α of 0.05 and power of 0.8. Mask power uses
adjudicated genuine-gap retrieval@10. The note gives an unavailable estimate
when the data have insufficient clusters or variation.
