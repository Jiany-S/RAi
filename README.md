# RAi — evidence-based citation review

RAi helps researchers find missing citations and check whether cited sources support manuscript
claims. ChatGPT reasons; RAi supplies bounded draft context, source passages and provenance,
coverage tracking, and proposed corrections. Researchers control decisions and exports.
The host path requires no researcher model API key and adds no hidden backend inference.

Presentation: **December 5, 2026**. [Delivery board](https://github.com/Jiany-S/RAi/issues/141) ·
[Current tasks](docs/delivery-plan.md).

**Graders:** start at the [December 5 readiness checklist](docs/submission-readiness-20261205.md)
and [final application report](docs/final-technical-report.md). The [earlier evidence index](docs/rubric-map.md)
preserves its pinned reproduction commands and experiments.

**Branch to use:** `main` for merged work; the submission-audit fixes are in
[PR #216](https://github.com/Jiany-S/RAi/pull/216). A branch or green check does not establish deployment.
The [UI team handoff](docs/chatgpt-ui-team-handoff.md) covers the embedded ChatGPT interface and
the [supporting-PDF workflow](docs/citation-review-supporting-pdfs.md) covers PDF intake.
Deployment and native account acceptance are recorded separately. The loopback walkthrough below
is a separate local development profile.

## Use RAi in ChatGPT

Start with the [professor's quickstart](docs/professor-quickstart.md) and its
[two short example ZIPs](examples/README.md). Each example is a one-page, six-paragraph
teaching manuscript. The [full connection guide](docs/connect-rai-chatgpt.md) includes detailed settings.
No terminal, local installation, or model API key is needed. Your ChatGPT account/workspace must
permit custom MCP connections. Attach the original manuscript and ask RAi to review it.

**AI-operated live check on `dc24a9b`:** The deployed build assessed **201/201** prepared paragraphs
and accounted for all 12 recorded evidence questions without a follow-up Continue prompt. Seven
questions explicitly lacked available evidence; no editable correction was offered in that run.
The earlier 0/201 failure remains recorded. The approved sign-in settings persisted, and the same
identity succeeded after 18 minutes 26 seconds idle. Broad unsupervised professor acceptance
remains open. See the [handoff receipt](docs/evidence/professor-handoff-20261205.json) and
[readiness record](docs/submission-readiness-20261205.md) for the tested boundaries.

## Start here

Use Node 24+ and pnpm 10.32.1:

```sh
pnpm install --frozen-lockfile
pnpm demo:review --fixture
```

`--fixture` loads the seeded walkthrough. Without it, `pnpm demo:review` opens an empty workspace
for your own draft.

1. Open the URL printed as `RAi local-only citation review panel: http://127.0.0.1:<port>`.
   The `main` draft shows **3 / 3** paragraphs assessed and **2** findings to review.
2. Click a highlighted sentence. The finding shows the claim, the source (_Attention Is All You
   Need_, abstract only, identity verified, support: Supported) and the proposed `\cite` change.
3. Choose **Accept suggestion**, then **Next** and **Reject suggestion**. The counters read
   **1 accepted** and **1 left unresolved**.
4. **Download edited sources** saves `rai-citation-edits.zip`. It contains only `main.tex`, with
   `\cite{vaswani2017attention}` added to the accepted sentence. `refs.bib` already has that key,
   so it is unchanged and not included. **Download result** saves the JSON report
   (`rai-citation-review-export@1`) with accepted 1, rejected 1 and unresolved 1.

This is a software demonstration. It uses a public abstract and scripted assessments. No model,
network, database or credential is involved, and no researcher decision is recorded. Keep private
drafts and source text outside Git and logs.

For the authenticated source-ZIP workflow, follow the [portal and ChatGPT walkthrough](docs/citation-review-hosted-journey.md).
The [ordinary supporting-PDF workflow](docs/citation-review-supporting-pdfs.md) adds signed-in PDFs, visible physical-page text and heading/paragraph selection, preserving the original manuscript.
To reproduce the success and stale-revision failure against disposable PostgreSQL, run this from a
clean checkout with Docker running:

```sh
pnpm install --frozen-lockfile
pnpm exec vitest run --project integration tests/integration/owned-review-journey.test.ts
```

Expected: `Test Files 1 passed (1)`, `Tests 1 passed (1)`, exit code 0. If Windows Docker
reports a container connection timeout, set `$env:TESTCONTAINERS_HOST_OVERRIDE='127.0.0.1'` in
that PowerShell window only and rerun.

On Windows, clone with `git -c core.autocrlf=false -c core.eol=lf clone ...` when the
system uses automatic CRLF conversion. Prettier and the recorded study hashes require the original
LF bytes.

## Current capabilities and limits

| Capability                                                        | State                                                                                              |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| LaTeX/BibTeX paragraph review, local preview and rescan           | Implemented; host judgments remain proposals                                                       |
| Selected-source search, exact evidence and original-source chains | Explicit local thirteen-tool profile; supplied corpus only                                         |
| Owned project hub, PDF/ZIP intake, snapshots and duplicate reuse  | Implemented with PostgreSQL and managed identity; current hands-off native acceptance remains open |
| Hosted source-ZIP paragraph review                                | Implemented; separate from the local evidence profile                                              |
| PDF manuscript review                                             | Implemented for bounded extracted text and page anchors; read-only guidance, no edited PDF         |
| Hosted evidence, authenticated decisions and saved reports        | Implemented; controlled native successes recorded, latest ordinary full-paper tryout failed        |
| Better citation-review performance than GPT                       | Unproven; exploratory results are preserved                                                        |

These are distinct profiles. The API evaluator uses its eight-tool/source contract; the local
source extension exposes thirteen tools, and the hosted project/paragraph tools have their own
ownership contract. Co-locating their code does not wire them together or establish deployment.

## Run the current components

| Command                                                                            | Purpose                                                                                                                   |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev` / `pnpm start`                                                          | Citation-project hub and authenticated hosted intake/review; start uses compiled output and deployment environment        |
| `pnpm mcp:dev` / `pnpm mcp:start`                                                  | Local citation-review stdio plus loopback operator panel                                                                  |
| `pnpm review:mcp --source-snapshot=/absolute/sources.json --citation-command=cite` | Explicit selected-source retrieval and cited-claim review profile                                                         |
| `pnpm eval:review:offline-pair`                                                    | Self-contained synthetic paired pipeline rehearsal; no real inference                                                     |
| `pnpm eval:review:api`                                                             | Explicit budgeted API experiment; never implicit in the product or CI                                                     |
| `pnpm format` / `pnpm verify`                                                      | Formatting and full validation; Python 3 and Docker/Linux containers are needed for study tests and integration/rehearsal |

For the project host, copy `config/citation-projects.env.example` to ignored `.env.citation-projects`,
configure private identity/database settings, and follow [intake setup](docs/citation-project-intake.md).
Use a migration credential for `pnpm projects:migrate`, then the documented restricted runtime
role. Native ChatGPT file downloads default to disabled until actual host origins are verified.

The default Docker image runs the citation-project host. Build `--target legacy` only for the
historical platform. The local anonymous review panel is not a public hosting endpoint.
Compose starts PostgreSQL by default; the historical app is opt-in with `--profile legacy`.
The citation-project process uses `pnpm dev` locally or its configured production image.
`pnpm container:build` and `pnpm container:smoke` check default fail-closed startup and the local
citation MCP catalog/open/report inside isolated containers. They do not validate remote hosting.

## Evidence and documentation

- [Delivery plan and owners](docs/delivery-plan.md) · [Architecture](docs/citation-review-architecture.md)
- [Authenticated upload/review/export journey](docs/citation-review-hosted-journey.md)
- [Research basis and taxonomy](docs/citation-review-research.md) · [Evaluation protocol](docs/citation-review-evaluation.md)
- [Source retrieval contract](docs/citation-review-source-retrieval.md) · [Owned intake](docs/citation-project-intake.md)
- [Fresh-paper study method](docs/citation-review-retrieval-study.md) · [Prospective amendments](docs/citation-review-retrieval-run-amendments.md)
- [Earlier prompt-study results](docs/citation-review-prompt-study-results.md): no demonstrated quality gain
- [Latest acquisition results](docs/citation-review-acquisition-v8-results.md): one useful-evidence win in five pairs, with extra model turns; retain retrieval repairs and simplify guidance
- [Failure matrix](docs/failure-matrix.md) · [Threat model](docs/threat-model.md) · [Submission evidence index](docs/rubric-map.md)
- [Current readiness](docs/submission-readiness-20261205.md) · [Application report](docs/final-technical-report.md) · [Professor connection](docs/connect-rai-chatgpt.md)
- [All current docs](docs/README.md) · [PR consolidation audit](docs/repo-consolidation.md)

The [three-paper model pilot](docs/citation-review-fresh-results.md) found equivalent labeled issue
counts among delivered reviews and higher overall tool use for RAi. The [public-index pilot](docs/citation-review-acquisition-results.md)
exposed a source-acquisition failure that left the review unresolved. Both studies retain failed
attempts. A [follow-up on publicly documented corrections](docs/citation-review-fresh-results.md#follow-up-with-citation-issues-documented-in-public-revisions) found and reproduced an evidence-ID conflict. Its fix preserves review state during query refinement. The model retests still stopped at the fixed proxy deadline.
The authenticated researcher pilot and timed acceptance measurements are tracked in [#112](https://github.com/Jiany-S/RAi/issues/112).

Historical Radar/Inbox/Scout commands have a `legacy:` prefix. Their code and evidence remain
available through the [history index](docs/history/README.md), outside this delivery backlog.
