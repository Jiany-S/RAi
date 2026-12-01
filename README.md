# RAi — evidence-based citation review

RAi helps researchers find missing citations and check whether cited sources support manuscript
claims. ChatGPT reasons; RAi supplies bounded draft context, source passages and provenance,
coverage tracking, and proposed corrections. Researchers control decisions and exports.
The host path requires no researcher model API key and adds no hidden backend inference.

Presentation: **December 5, 2026**. [Delivery board](https://github.com/Jiany-S/RAi/issues/141) ·
[Release candidate #174](https://github.com/Jiany-S/RAi/pull/174) · [Current tasks](docs/delivery-plan.md).

## Start here

Use Node 24+ and pnpm 10.32.1:

```sh
pnpm install --frozen-lockfile
pnpm demo:review
```

This opens a local synthetic review walkthrough. It needs no database, model key or paid call.
It demonstrates review/evidence/preview/decision/export behavior, not model accuracy or a hosted
ChatGPT connection. Private drafts and source text belong outside Git and logs.

## Current capabilities and limits

| Capability                                                        | State                                                                                        |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| LaTeX/BibTeX paragraph review, local preview and rescan           | Implemented; host judgments remain proposals                                                 |
| Selected-source search, exact evidence and original-source chains | Explicit local thirteen-tool profile; supplied corpus only                                   |
| Owned project hub, PDF/ZIP intake, snapshots and duplicate reuse  | Implemented with PostgreSQL and managed identity; actual-account acceptance remains required |
| Hosted source-ZIP paragraph review                                | Implemented; separate from the local evidence profile                                        |
| Whole-draft PDF citation review                                   | Unfinished; current PDF intake provides bounded extracted text                               |
| Hosted gap evidence, authenticated decisions and saved reports    | Implemented in owned profile v3; deployment/actual-account acceptance pending                |
| Better citation-review performance than GPT                       | Unproven; exploratory results are preserved                                                  |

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
- [Failure matrix](docs/failure-matrix.md) · [Threat model](docs/threat-model.md) · [Course rubric](docs/rubric-map.md)
- [All current docs](docs/README.md) · [PR consolidation audit](docs/repo-consolidation.md)

The three fresh-paper packets and provisional annotations are hash-pinned; semantic evaluation
and independent researcher adjudication remain pending. Scripted coverage counters, exact quotes
and green CI establish software behavior, not supported scientific judgments or user acceptance.

Historical Radar/Inbox/Scout commands have a `legacy:` prefix. Their code and evidence remain
available through the [history index](docs/history/README.md), outside this delivery backlog.
