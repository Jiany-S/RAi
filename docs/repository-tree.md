# Repository tree

Implemented Sprint 1 modules appear below. Generated output, credentials, local runtimes,
dependencies and reserved `.gitkeep` directories are omitted. Reserved Scout/embedding/Jev/cascade
directories do not imply implemented features.

```text
RAi/
├── .github/workflows/ci.yml          # locked validation + offline rehearsal
├── docs/                            # contracts, architecture, threat/failure/eval/demo, ADRs
│   ├── sprint-1.md
│   ├── sprint-1-closeout.md
│   ├── openalex.md
│   ├── email-import.md
│   ├── radar.md
│   └── workflow-review.md
├── evals/
│   ├── baselines/synthetic.ts
│   ├── datasets/paper-relevance/     # synthetic manifest and held-out readiness
│   ├── fixtures/                    # synthetic profile, papers, EML and relevance labels
│   ├── metrics/                     # accuracy, precision@k, nDCG@k
│   └── runners/                     # synthetic smoke and Radar plumbing
├── scripts/
│   ├── init-local-auth.mjs
│   ├── demo-projects.mjs
│   ├── demo-email.mjs
│   ├── demo-workflows.mjs            # shared restricted MCP child launcher
│   ├── rehearse-workflows.mjs        # disposable compiled REST/MCP engineering chain
│   └── validate.mjs
├── src/
│   ├── cli/review-draft.ts           # separate authenticated interactive operator channel
│   ├── connectors/
│   │   ├── papers.ts
│   │   └── openalex/                # normalization, live/offline providers and CLI
│   ├── db/
│   │   ├── migrations/              # 0000 foundation, 0001 projects, 0002 EML, 0003 review
│   │   ├── repositories/            # projects, emails, drafts/proofs/decisions
│   │   ├── schema/
│   │   ├── client.ts
│   │   └── migrate.ts
│   ├── domain/                      # project service/contracts; approvals; context/errors
│   ├── email/                       # MIME parsing, triage, service and repository interface
│   ├── http/routes.ts
│   ├── mcp/                         # stdio entry point and platform tool adapters
│   ├── observability/               # IDs, safe logger/metrics, bounded operations
│   ├── security/                    # config, local auth, input and review credentials
│   ├── workflows/
│   │   ├── contracts.ts
│   │   ├── academic-inbox/           # model schema, Bedrock, template, draft/review
│   │   └── research-radar/           # public query, tokenization, ranking and workflow
│   ├── jobs/queue.ts                # explicit pg-boss factory; no automatic worker
│   ├── composition.ts
│   ├── platform.ts
│   ├── app.ts
│   ├── health.ts
│   └── main.ts
├── tests/                           # unit, e2e, security, failures, real-PG integration
├── Dockerfile
├── docker-compose.yml
├── package.json
├── pnpm-lock.yaml
├── vitest.config.ts
├── README.md
├── CONTRIBUTING.md
└── SECURITY.md
```
