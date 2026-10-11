# Repository tree

Sprint 1 adds src/domain/project-profile (DTOs/service/repository contract), src/db/schema/projects.ts,
src/db/repositories/projects.ts and migration 0001, src/platform.ts and composition.ts, src/http/routes.ts,
expanded local MCP adapters, security/auth.ts, observability/operation.ts and workflows/contracts.ts.
Tests add project coverage in each category. scripts/init-local-auth.mjs and demo-projects.mjs support
the synthetic project-only demo. OpenAlex now contains normalization, live/offline providers and a CLI;
src/connectors/papers.ts is the common provider interface. Other connector/ranking/drafting directories
remain reserved for teammates. evals/fixtures/openalex-synthetic.json and dedicated unit/failure tests
support this provider; docs/openalex.md records its contract and evidence.

EML import adds src/email/{parse,triage,service,repository}.ts, src/db/schema/emails.ts,
src/db/repositories/emails.ts and additive migration 0002 with its snapshot. Production composition
installs the importEmail binding. scripts/demo-email.mjs and evals/fixtures/eml supply the synthetic
REST/MCP demo. Tests add parser/triage, authorization/privacy/failure and real PostgreSQL import
coverage; docs/email-import.md and email-validation.md record the supported profile and evidence.

Generated artifacts, local runtimes, credentials, dependencies, and Git internals are omitted.
Reserved directories contain only .gitkeep until implemented.

```text
RAi/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug.yml
│   │   ├── experiment.yml
│   │   └── feature.yml
│   ├── workflows/
│   │   └── ci.yml
│   ├── CODEOWNERS
│   └── PULL_REQUEST_TEMPLATE.md
├── docs/
│   ├── adr/
│   │   ├── ADR-0001-modular-monolith.md
│   │   ├── ADR-0002-postgresql-project-profile.md
│   │   ├── ADR-0003-mcp-adapter.md
│   │   ├── ADR-0004-human-controlled-communication.md
│   │   ├── ADR-0005-source-backed-facts.md
│   │   ├── ADR-0006-email-provider-abstraction.md
│   │   ├── ADR-0007-decision-strategy.md
│   │   └── ADR-0008-primary-agentic-workflow.md
│   ├── api-contracts.md
│   ├── architecture.md
│   ├── data-governance.md
│   ├── demo-plan.md
│   ├── evaluation-plan.md
│   ├── failure-matrix.md
│   ├── project-charter.md
│   ├── repository-tree.md
│   ├── rubric-map.md
│   └── threat-model.md
├── evals/
│   ├── baselines/
│   │   └── synthetic.ts
│   ├── datasets/
│   │   ├── collaborator-fit/
│   │   ├── email-triage/
│   │   └── paper-relevance/
│   ├── fixtures/
│   │   └── smoke.ts
│   ├── metrics/
│   │   └── accuracy.ts
│   ├── runners/
│   │   ├── evaluate.ts
│   │   └── smoke.ts
│   └── types.ts
├── results/
│   └── README.md
├── scripts/
│   └── validate.mjs
├── src/
│   ├── connectors/
│   │   ├── email/
│   │   ├── github/
│   │   ├── openalex/
│   │   ├── overleaf-git/
│   │   └── semantic-scholar/
│   ├── db/
│   │   ├── migrations/
│   │   │   ├── meta/
│   │   │   │   ├── _journal.json
│   │   │   │   └── 0000_snapshot.json
│   │   │   └── 0000_foundation_probe.sql
│   │   ├── repositories/
│   │   ├── schema/
│   │   │   └── foundation.ts
│   │   ├── client.ts
│   │   └── migrate.ts
│   ├── decisioning/
│   │   ├── cascade/
│   │   ├── embedding/
│   │   ├── jev/
│   │   ├── keyword/
│   │   ├── llm/
│   │   └── types.ts
│   ├── domain/
│   │   ├── approvals/
│   │   ├── collaborators/
│   │   ├── email/
│   │   ├── papers/
│   │   ├── project-profile/
│   │   └── runs/
│   ├── jobs/
│   │   └── queue.ts
│   ├── mcp/
│   │   ├── auth/
│   │   │   └── README.md
│   │   ├── tools/
│   │   ├── main.ts
│   │   └── server.ts
│   ├── observability/
│   │   ├── context.ts
│   │   ├── logger.ts
│   │   └── metrics.ts
│   ├── security/
│   │   ├── config.ts
│   │   └── input.ts
│   ├── workflows/
│   │   ├── academic-inbox/
│   │   ├── collaborator-scout/
│   │   └── research-radar/
│   ├── app.ts
│   ├── health.ts
│   └── main.ts
├── tests/
│   ├── e2e/
│   │   ├── health.test.ts
│   │   └── mcp.test.ts
│   ├── failures/
│   │   └── degradation.test.ts
│   ├── integration/
│   │   └── postgres.test.ts
│   ├── security/
│   │   └── logging.test.ts
│   └── unit/
│       └── foundation.test.ts
├── .dockerignore
├── .editorconfig
├── .env.example
├── .gitignore
├── .node-version
├── .npmrc
├── .prettierignore
├── .prettierrc.json
├── CONTRIBUTING.md
├── docker-compose.yml
├── Dockerfile
├── drizzle.config.ts
├── eslint.config.js
├── LICENSE
├── package.json
├── pnpm-lock.yaml
├── README.md
├── SECURITY.md
├── tsconfig.build.json
├── tsconfig.json
└── vitest.config.ts
```
