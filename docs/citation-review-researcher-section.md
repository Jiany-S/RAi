# Review and cite one manuscript section

The `researcher-section@1` workflow adds optional section selection to the existing open
tool. The default `owned-source-review@3` catalog has 15 tools. With supplied sources
enabled, `owned-source-review@4` exposes 20 tools and the
[supplied-source development profile](citation-review-supplied-sources.md) provides scoped
cited-source access and evidence-window receipts. Both use authenticated researcher decisions
and the existing report journal. The eight-tool evaluator and thirteen-tool local source
profile have separate contracts.

## Researcher run

1. Keep a copy of the original project. Sign in, upload the LaTeX/BibTeX ZIP and open **Citation review**.
   [Add permitted supporting-paper PDFs](citation-review-supporting-pdfs.md), inspect their available
   physical pages and supplied identity, then choose a heading or displayed paragraph. Advanced
   original-path/line selection remains available for complete paragraphs in reachable TeX, up to 200 lines.
2. Copy the review prompt into a fresh ChatGPT chat with the matching development RAi profile.
   Supply the permitted source set. The open tool binds the scope to the owned current source
   snapshot. It rejects empty, partial-paragraph and unreachable selections. The host reads
   each whole paragraph once, with nearby attribution context, and checks evidence for material
   findings. A selected paragraph sweep is separate from existing-source verification and
   literature coverage.
3. Open the signed-in RAi review page. Check the selected range, assessed and unassessed counts
   and out-of-scope count. Use **Inspect source evidence** to see source identity, inspected
   version/scope, exact text and proposed correction. Review the original claim, reason and
   qualifications. A confirmed generic template can preview a missing-credit finding when the
   inspected source fully supports the exact claim and attribution is unambiguous. Accept or reject
   material proposals in the signed-in page. Rejected suggestions and claims without adequate
   evidence remain unresolved.
4. Save guidance and download the accepted source ZIP. It includes changed `.tex` and `.bib`
   copies at their original relative paths. Inspect and overlay them on a copy of the original
   project. The active run's guidance JSON includes the report, decisions and complete reviewed
   source map. Confirm the citation style against the manuscript's own template.
5. After expiry or restart, use **Download saved accepted source changes** next to the saved report
   for the same current draft. A current checkpoint must retain its source binding and an accepted
   correction to offer the ZIP. The saved report lists the recorded decisions and edit previews.
   Open a fresh review to continue assessing a draft or after replacing one. The first assessed
   batch is checkpointed before optional evidence work. Later unsaved work can be lost. Save
   partial guidance if the run stops with work outstanding.

The code treats parser warnings conservatively. The review may be partial even when every issued
paragraph was assessed. Neighbors provide bounded context only and receive no coverage credit.
The public adapter is off by default and may be opted into for public Crossref/arXiv metadata and
available abstracts. A DOI identifies a version of record when that is the identified record.
For preprints, use the actual versioned identifier where available. Passage scope is whatever
was inspected. PDF review, private source grants and publisher or institutional access are
outside this rehearsal. There is no automatic manuscript writeback.

## Clean-checkout engineering rehearsal

Use Node 24+ and pnpm 10.32.1 with Docker running Linux containers. The pinned path on the
development machine is specified in the task handoff. Run from this branch:

```powershell
pnpm install --frozen-lockfile
$env:RAI_RESEARCHER_SECTION_REHEARSAL_DIR = '.tools/researcher-section-rehearsal'
pnpm exec vitest run --project integration tests/integration/owned-review-journey.test.ts
```

The test uses local HTTP, PostgreSQL 17, the MCP SDK and fixture sign-in. The sources and draft
are labelled synthetic software examples. The evidence adapter, host labels and researcher
actions are scripted, with no network source lookups, model calls or paid inference. The
run wrote these artifacts in the opt-in destination:

| Artifact                          | Contents                                                     |
| --------------------------------- | ------------------------------------------------------------ |
| `original-synthetic-source.zip`   | Exact input uploaded to the owned portal                     |
| `rai-accepted-source-changes.zip` | Changed `sections/background.tex` and `refs.bib` copies      |
| `proposed/`                       | Assembled source files for source checks and compilation     |
| `rai-citation-review.json`        | Original and proposed sources, evidence, decisions and scope |
| `partial-checkpoint.json`         | First saved assessment before evidence inspection            |
| `catalog.json` and `trace.jsonl`  | Exact advertised tool catalog and synthetic workflow events  |

The captured catalog SHA-256 (UTF-8 file, sorted by tool name) is
`8c4398c7a9608661e55eff02c435306eeca8aa701dfc2d8bd210176b6b37cba2`.
The fixture template uses the standard `\cite` command with insertion before punctuation and the
manuscript's `plain` BibTeX style. The accepted-source ZIP SHA-256 is
`bafbe76bfc33785d8917883a7185252b1344597723a8cc13307ede80b080a64a`.
Raw trace run IDs and timestamps vary.

The first checkpoint records 2 of 5 selected paragraphs assessed. The final recorded sweep
assesses 5 of 5, with 3 parsed paragraphs outside scope. The scripted operator accepted 3
placements using 2 distinct works and rejected another source suggestion. The original-work
control passes unchanged. The existential token-caching clause gets its own placement while
the adjacent universal performance assertion remains unresolved. The rejected source does
not enter the export and its claim also remains unresolved. The assembled export compiled
with LaTeX/BibTeX on the development machine, producing two bibliography entries without
undefined citation warnings in the final pass. Browser-session revocation or snapshot
replacement during ZIP preparation blocks the binary response. Repackaging the exact original
source files creates a new snapshot and never restores old approvals.

To compile the test output on a machine with LaTeX and BibTeX, run from the artifact's
`proposed/` directory. RAi does not run these commands as part of a host review.

```powershell
pdflatex -halt-on-error -interaction=nonstopmode main.tex
bibtex main
pdflatex -halt-on-error -interaction=nonstopmode main.tex
pdflatex -halt-on-error -interaction=nonstopmode main.tex
```

## Verification receipt

Executable snapshot `eb7596237bccec2841d8a0780ecdd2c4fbc2b134` passed `pnpm verify` on
December 3, 2026, with Node 24.22.3, pnpm 10.32.1 and Docker Desktop Linux. It passed 2,305
unit/e2e/security/failure tests, 101 PostgreSQL tests and 28 Python tests, plus typecheck, lint,
formatting, offline evaluations, app and container builds, container smoke and the legacy offline
rehearsal. The final artifacts confirmed the catalog and archive hashes above. Applying only the
actual downloaded copies to the original ZIP reproduced the reviewed source bytes and compiled
with two bibliography entries and no undefined citations.

The preliminary run was stopped during PostgreSQL checks after the independent review found and
reproduced a file/directory path collision in ZIP export. The fixed archive writer rejects that
collision in both insertion orders, including case aliases. The new boundary tests cover that
case, unsafe paths, limits, UTF-8 roundtrip and selected paragraph context and coverage. The exact
implementation run above includes the fix. Authentication and functional checks used synthetic
fixtures, with no paid model calls.

## Native and human acceptance

A first native ChatGPT `6.2 High` staging attempt retained partial guidance with a cached
15-tool client schema and zero accepted exports. A separate `1dd3876` transport repair then
passed one actual native refresh and exposed all 20 tools. A fresh native review assessed
2/2 selected paragraphs with two outside scope, produced one supported preview and retained
unresolved clauses. Scripted signed-in browser acceptance/rejection yielded matching active
and saved source ZIPs whose exact downloaded TeX/BibTeX compiled without repairs.

The [source development results](citation-review-source-development-results.md) retain both
first attempts, precise capture limits, the separate negative proxy comparisons and current
verification evidence. Native post-restart source delivery was not exercised in the new run.
The source bundle was developer-prepared permitted text; this is engineering acceptance.

The [one-researcher pilot kit](researcher-section-pilot/README.md) is available. Enrollment,
consent, source preparation and condition freezing remain pending. Decisions, feedback and
author time remain unrecorded.
