# Citation-review API controller: whole-paper context capacity

Status: offline engineering evidence for #145, measured November 28, 2026. No model was called
and nothing was spent. These runs establish context capacity and plumbing for the API controller,
not review quality, cost or any improvement over a generic reviewer.

## Problem

The #142 controller placed whole tool results in model context under a 24,000-byte request cap.
The packaged RAi instruction (11,232 B) plus the eight tool schemas already use most of that cap,
and full results grow with the paper:

| Measured on the synthetic fixtures below | Conference (52.7 KB, 49 paragraphs) | Journal (137.9 KB, 111 paragraphs) |
| ---------------------------------------- | ----------------------------------- | ---------------------------------- |
| Full report after one finding/paragraph  | 91.0 KB                             | 231.9 KB                           |
| Export (report + draft + proposed draft) | 198.0 KB                            | 511.7 KB                           |
| Paragraph item in a batch, median / max  | 3,083 / 4,118 B                     | 3,379 / 4,522 B                    |
| Batches refused at the old `maxBytes`    | 26 of 49                            | 89 of 111                          |

A batch carries the paragraph, up to 600 characters on either side, cited-reference metadata and
the gap instructions. The old preamble asked for 4,000-byte batches, so most realistic paragraphs
could not be issued. The export also exceeded the old 128 KB tool-result cap.

## What changed (`citation-review-agent@2`, `citation-review-views@2`)

- **Typed views.** The model sees `evals/agents/citation-review-views.ts` views, not whole results.
  Report lists (findings, evidence, previews, decisions) are summaries filled to a byte budget,
  each with `{offset, shown, total, nextOffset, deferred}`. A non-null `nextOffset` always advances.
  A deferred list was not shown because an earlier list consumed the budget: request that list
  separately at its `offset`; its null `nextOffset` does not claim completion. A requested page
  with remaining items but no complete item that fits returns a `context-limit`, as does an initial
  report that shows no items at all. Invalid offsets fail; `offset === total` is a terminal empty page.
  Exports show per-file byte counts and SHA-256
  hashes only. Full results stay in controller memory and on the server.
- **Nothing is cut.** Findings keep the exact server claim and span. Batches and complete evidence
  items (including `inspectedText`) are shown whole or not at all. An evidence passage that is an
  exact slice of `inspectedText` is shown by offsets instead of being repeated. A view that cannot
  fit is a `context-limit` stop or an explicit listed-but-not-shown item, never a shortened copy.
- **`rai_view_page`.** A controller-local, read-only tool pages lists from the last server
  results, returns one claim's surrounding text, or one complete evidence item. It makes no server
  call and is available identically in both instruction modes.
- **Same observation budget in both modes.** `maxObservationBytes` (default 4,500) bounds the
  model-visible observation, measured as escaped in the request. The run stops before any model
  call if the fixed text plus this budget exceeds `maxContextBytes`. The longer RAi instruction
  therefore costs fixed bytes, never observation room: generic and RAi runs see the same views.
- **Controller-set batches.** `rai_review_next_batch` receives the largest batch the observation
  budget allows (`maxBatchParagraphs`, default 4). A paragraph that cannot fit stops with
  `context-limit` and partial coverage; the server cannot skip it.
- **No assessment of unseen text.** `rai_review_record_evidence_assessment` is refused locally
  with `EVIDENCE_NOT_SHOWN` unless the item's complete text was shown in this revision. Items too
  large to show are returned in `evidenceTooLargeForContext` (IDs only).
- **Explicit larger profiles.** The controller accepts `maxContextBytes` up to 96,000, but the API
  runner requires it to fit `maxBodyBytes`. The runner and OpenRouter adapter share a hard 64,000-byte
  encoded request ceiling (`maxBodyBytes`, default 32,000; minimum 4,000). The whole-paper profile
  retains its 40,000-byte context and 48,000-byte body bounds. A larger
  profile is a per-step cost decision. Stable context (session handle, tool catalog) now precedes
  the changing observation so a provider may reuse a cached prefix; no cache discount is assumed
  and the ledger still reserves the full token ceiling.

The 64,000-byte ceiling is checked on the full UTF-8 JSON request, including escaping and schema,
before ledger reservation or dispatch. Reserving 100,000 input tokens leaves a 36,000-token framing
margin under a conservative one-token-per-request-byte assumption. This is a bounded admission
policy, not a guarantee for every model tokenizer, provider framing or future billing change.
Confirmed usage and cost still reconcile the ledger; unknown cost remains unknown and blocks
further dispatch. Dry-run plans and shared run metadata record the body ceiling and view version;
the manifest hash remains the hash of the exact supplied manifest. Freeze these values and the
source commit before held-out execution.

## Rehearsal

`pnpm eval:review:capacity` runs two deterministic synthetic projects
(`evals/fixtures/synthetic-paper.ts`, `synthetic-paper@1`) through the real MCP server, review core,
views and OpenRouter request encoding with a fake transport and ledger. A scripted driver acts only
on the model-visible context: it proposes one uncited sentence per paragraph, inspects, assesses
and previews three findings spread across the paper (so later pages must be fetched), exports and
finishes. Its "supported" labels are plumbing, not judgments. The fixtures are self-authored
template prose with realistic size and structure; they are not development papers or labels.

The following table records the earlier `citation-review-views@1` rehearsal. Its byte measurements
are historical, not current `@2` measurements; rerun the command above for the changed catalog and
pagination metadata. The profile bounds are unchanged.

| Profile                       | Paper      | Mode    | Outcome       | Coverage | Steps | Views | Previews | Fixed request | Max request | Max body | Total sent |
| ----------------------------- | ---------- | ------- | ------------- | -------- | ----- | ----- | -------- | ------------- | ----------- | -------- | ---------- |
| default (24 KB / 32 KB)       | conference | generic | context-limit | 2/49     | 5     | 0     | 0        | 7,819 B       | 12,030 B    | 12,385 B | 55.6 KB    |
| default (24 KB / 32 KB)       | conference | RAi     | context-limit | 2/49     | 5     | 0     | 0        | 19,251 B      | 23,462 B    | 23,817 B | 112.7 KB   |
| default (24 KB / 32 KB)       | journal    | generic | context-limit | 3/111    | 5     | 0     | 0        | 7,819 B       | 12,189 B    | 12,544 B | 53.1 KB    |
| default (24 KB / 32 KB)       | journal    | RAi     | context-limit | 3/111    | 5     | 0     | 0        | 19,251 B      | 23,621 B    | 23,976 B | 110.3 KB   |
| whole-paper-40k (40 KB/48 KB) | conference | generic | finished      | 49/49    | 48    | 5     | 3        | 7,820 B       | 27,556 B    | 27,911 B | 1.09 MB    |
| whole-paper-40k (40 KB/48 KB) | conference | RAi     | finished      | 49/49    | 48    | 5     | 3        | 19,252 B      | 38,988 B    | 39,343 B | 1.63 MB    |
| whole-paper-40k (40 KB/48 KB) | journal    | generic | finished      | 111/111  | 83    | 8     | 3        | 7,820 B       | 27,741 B    | 28,096 B | 1.90 MB    |
| whole-paper-40k (40 KB/48 KB) | journal    | RAi     | finished      | 111/111  | 83    | 8     | 3        | 19,252 B      | 39,173 B    | 39,528 B | 2.84 MB    |

`whole-paper-40k` uses `maxContextBytes` 40,000, `maxObservationBytes` 20,000 (batches up to
16,533 B) and an OpenRouter body cap of 48,000 B. Tests assert that each paragraph was shown exactly
once and byte-for-byte, that every finding's claim equals its source span, that traces contain no
draft text, and that generic and RAi runs receive identical observations apart from random IDs.

## Interpretation and decisions needed

- Under the default 24 KB cap, RAi mode has about 4.7 KB per observation. That is too small for
  realistic paragraphs with their context: both modes stop at the same early paragraph with honest
  partial coverage. Pagination cannot fix this, because a paragraph must be shown whole.
- An explicit 40 KB profile reviews both synthetic papers completely. The cost is per step:
  the RAi conference run sent 1.63 MB of request bodies. As a rough planning figure (about
  3.5–4 bytes per token for this JSON-heavy text, to be replaced by measured usage), that is
  roughly 400k–470k input tokens per RAi whole-paper run, plus output tokens for 48 steps.
  A real model's step count will differ from the scripted driver's.
- Proposed for the development smoke (#145 step 4): `whole-paper-40k`, one development paper,
  both modes, then set experiment volume from the measured `usage.cost`. Lowering the per-step cost
  further would mean a shorter effective instruction, smaller batch context, or provider caching;
  each changes the compared conditions and must be frozen before held-out runs.
- Server-side pagination of `rai_review_report`/`rai_review_export` would also help the actual
  ChatGPT host. That changes the shared tool contract and needs agreement with Jiany and Amir; the
  controller-side views here do not change any MCP schema.

## Limits

Synthetic fixtures only. Real LaTeX (macros, tables, long methods paragraphs, `\input` trees) and
real abstracts/full-text passages (up to the 12,000-byte evidence bound) may be larger. Evidence
over the observation budget is listed but cannot be assessed in that profile. Eviction keeps only
the latest few views; a real model must use `rai_view_page` to revisit earlier pages. No live
provider, billing, latency or model-quality result is implied.

## Running a paid development smoke

No paid run has been made. For an authorized development smoke, prepare a
`citation-review-api-run@1` JSON manifest with the explicit OpenRouter model and provider,
separately verified input and output price ceilings and their dates and URLs, a capacity profile,
optional overrides, and a per-case USD ceiling. Set the comparison condition and use the same
case files, frozen source snapshot, template, and limits in both conditions. Each case specifies
a repo-relative directory under `evals/` or `results/`, a root TeX file, and every allowed TeX
and BibTeX file with its SHA-256. Keep gold outside the case directory. The source snapshot is
`citation-review-sources@1` JSON with `records` and its own manifest SHA-256. Name the confirmed
citation template in `template` and set `outputDir` under `results/`.

Supply `OPENROUTER_API_KEY` through the environment and run
`pnpm eval:review:api path/to/manifest.json --dry-run` first. It validates inputs and the
ledger, reports the reservation-based upper bounds and remaining lifetime and allocation
headroom, and makes zero transport calls. Run the same command without `--dry-run`
only after reviewing the plan.
The runner uses the frozen snapshot for source access. It performs one case at a time and
uses one provider attempt per model step.

Set the shared ledger's absolute path, lifetime project cap, verified prior spend and provenance,
and the development `ledger.allocationUsd` and `ledger.allocationProvenance`. The allocation must
fit the lifetime headroom. Before each case the unspent allocation must cover its full ceiling.
The default `ledger.create: false` requires an existing ledger. Set it to `true` to provision a
new path on execution. A dry run shows `would-create` for an unused path with an existing parent
and leaves the configured ledger file and any existing contents untouched. Blocked or unsettled
accounting stops execution. Reconcile unknown charges before running again.

Every call reserves the full 100,000-token input ceiling plus the configured output token
ceiling at the verified prices. The per-case ceiling must cover spend already incurred in
that case plus one full reservation before each call. Planning bounds are deliberately loose.

Shared content-free JSON goes to `<outputDir>/runs/<runId>/<caseId>.json`. The full report
goes to the Git-ignored `<outputDir>/private/<runId>/<caseId>.json` and may contain manuscript
and source text. Keep the private directory within the authorized evaluator environment.

## Building a frozen source snapshot

Use `pnpm eval:review:sources path/to/spec.json` with a
`citation-review-sources-build@1` specification. The `case` section uses the runner's
hashed case directory, root TeX file, and declared TeX and BibTeX inputs. `cache-only`
is the default and replays `cacheDir` with zero network requests. Live resolution requires
`mode: "live"` and the explicit `--live` flag. It uses the bounded Crossref and arXiv
resolvers on bibliography and candidate metadata. The builder has only been tested offline.

Use an evaluator-side, hashed `candidatePool` JSON array of DOI, arXiv ID (optionally
with a version), or title objects. Mix non-bibliography gold candidates with distractors
before supplying the pool. Keep labels outside the builder's inputs. Exact identifiers
and verified metadata matches can enter the snapshot. Title-only lookups cannot establish
identity with the existing matcher. Identity conflicts are excluded. Any abstract over
12,000 UTF-8 bytes is omitted in full.

When a pool is supplied or `declaredCounts.nonBibGoldCandidates` is positive, the builder
refuses to publish a snapshot unless the pool adds a verified work beyond the bibliography.
It warns in the evaluator-only report when `declaredCounts.distractors` falls below
`minimumDistractorRatio` times the declared gold-candidate count. The default ratio is five.
These counts are evaluator declarations. The builder can verify that some works were added.

Set separate `output.snapshotPath` and `output.reportPath` under `results/`. Keep the
report evaluator-only. Put the snapshot path and the printed SHA-256 in the API runner's
`sourceAccess` and use the same snapshot for both conditions.

Discovery uses `snapshot-bm25@1` to rank the frozen pool by normalized title and abstract. It drops a fixed list of common English function words, treats each remaining query term once, and returns up to five positive-scoring works. Queries over 300 characters or 48 normalized tokens after stopword removal produce a discovery-unavailable result. Generic and RAi use the same snapshot, discovery settings, and evidence-stage limits. Freeze the snapshot SHA-256 and discovery settings before held-out runs.

## Scoring runs

Run `pnpm eval:review:score path/to/spec.json` with a
`citation-review-score-runs@1` specification. Each entry in `runs` supplies its
`condition` and repo-relative paths for `sharedArtifact`, `privateArtifact`,
`caseFile`, and `labelsFile`. Set `seed`, `resamples`, `overlapThreshold`, and
`includeDisputed`, and give a new `output` path under `results/`. An optional
`splitManifest` must cover the scored cases. Held-out cases require it to be frozen.

Keep the private report and gold evaluator-side. The private envelope binds the report
to its run and case IDs. Its exact-byte SHA-256 is stored in the shared artifact.
When an attempted run has no report, the scorer reopens the verified draft with the
same template and zero assessments. It retains the failed attempt and counts the
reconstruction separately. The aggregate records the scoring version, file hashes,
options, condition totals, and paper-family intervals. It contains no manuscript,
claim, or source text. Scripted rehearsal results establish pipeline behavior only.

Shared runner metadata now adds `comparison` with
`schemaVersion: 'citation-review-comparison@1'`, the exact validated `pricing` configuration
and `perCaseUsdCeiling`. This records existing admission settings; it changes neither model
calls nor spending behavior. Existing model/provider, effective limits, source/discovery,
code/lock/runtime, template, profile and body/view pins remain recorded alongside it.

The artifact scorer applies `citation-review-pairing@1` before producing a paired estimate:

- A paper family must have the same complete case/attempt multiset in both conditions.
  It never selects a convenient matched subset from an otherwise incompatible family.
- Every corresponding case must have present, valid, equal recorded model/provider,
  all effective limits (including observation/context/output, steps/tools, deadline, batch and
  result size), source-access mode/snapshot hash, discovery settings, code/lock/runtime/view,
  profile/body admission settings, template, pricing/per-case ceiling and allocation ceiling.
- Instruction/guidance metadata, manifest hash, run IDs, output paths, realized spend/usage,
  timings and failures intentionally need not match. These differ by condition or outcome.
- Missing/invalid historical pins are not replaced with guessed defaults. The family is
  excluded from paired estimates, while **all runs remain in per-condition denominators**.

`pairedCompatibility` reports shared/compatible/excluded/unpaired family counts and static
exclusion reasons (`case-inventory-mismatch`, `unverifiable-settings`, `settings-mismatch`).
Input provenance includes each run's selected comparison-settings hash, or null when
unverifiable. No compatible families yields zero paired families and null paired estimates;
the individual condition results remain available.

This gate establishes equality of recorded settings, not proof of an independently identified
provider checkpoint or actual runtime tool catalog. No separate tool-catalog hash is recorded;
tool comparability is limited to matching code, dependency lock, runtime and view-version pins.
Realized ledger balances need not match between sequential runs. This gate does not prove equal
external ledger headroom or complete experimental fairness: admission and the frozen protocol must
ensure both conditions have their planned case budget available. Failures, abstentions and budget
stops remain outcomes, not pairing exclusions. Freeze a clean checkout and actual tool surface
before experiments. Generic versus RAi guidance remains the intended difference. Offline
mismatched-budget tests establish this gate's behavior, not model quality or live provider
compatibility.
