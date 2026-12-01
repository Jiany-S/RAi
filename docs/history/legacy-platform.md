# Historical Radar, Inbox and Scout platform

Retained from the pre-consolidation README for historical workflow reproduction. Relative links
and explicit legacy command names are adapted to this location. The current product and tasks
are in the [README](../../README.md) and [delivery plan](../delivery-plan.md).
The Compose app requires `--profile legacy` and Docker's `legacy` target.

The following launch instructions describe the retained Radar, Inbox, and Scout platform.
They are preserved for reproducibility and reusable infrastructure, and are not the citation-review
plugin launch path. Earlier sprint plans and results are historical evidence for those workflows.

[Sprint 3: connected research workspace plan](platform/sprint-3.md) targets October 26–November 15, 2026.
It specifies managed identity, selected sources, browser onboarding and authenticated hosted MCP;
these are planned deliverables, not verified integrations or a public launch.

Collaborator Scout now has owned REST/MCP execution and durable run, step, ranking,
response, presentation and feedback records. See [Scout platform](platform/scout-platform.md)
for configuration and the disposable synthetic replay demonstration (`pnpm legacy:demo:rehearsal`).
Replay demonstrates engineering behavior; live pretrained quality remains unmeasured.

EECE 503P / 798S Agentic Systems, Path A. RAi connects research projects to papers and academic email.

The working portion provides **source-backed Project Profiles persisted in PostgreSQL, owned REST
operations and local MCP tools**. Health/readiness, the pg-boss factory, synthetic evaluation,
Docker and CI are preserved. OpenAlex live retrieval and deterministic offline paper fixtures are
available through a shared provider interface and explicit CLI commands. Authorized manual EML import,
deterministic triage and project matching now work through REST/local MCP with durable owner-scoped
deduplication. Production composition now binds deterministic Radar, durable reply drafts and
transactional internal review. Radar preserves partial retrieval warnings. Pretrained drafting
requires explicit Bedrock configuration; offline templates are a separate mode. RAi has no send capability.

## Launch

Requires Node 24+, pnpm 10.32.1, Docker with Linux containers and free ports 3000/5432.

```sh
pnpm install --frozen-lockfile
pnpm legacy:auth:init
# Edit ignored .env: choose POSTGRES_PASSWORD and match it in DATABASE_URL.
docker compose up -d postgres
pnpm db:migrate
pnpm build
pnpm legacy:dev
```

auth:init creates .env from .env.example if needed and generates random local credentials.
It restricts the file to the current Windows user or POSIX mode 0600 before writing secrets.
It refuses to replace existing credentials. Tokens are written only to ignored .env, never stdout.
Do not commit or share them. They authenticate local subjects; no university OAuth is implied.
Private calls fail closed if no credentials are configured. No model/API credential is needed
for project development. Use letters/digits/underscores for this local Compose DB password.

In another terminal, run the synthetic project-only REST → MCP → REST demonstration:

```sh
pnpm legacy:demo:projects
```

It creates a persistent synthetic project, reads it through the actual compiled MCP stdio server,
updates it over REST, and lists it. Each run adds a new project; generated IDs/times vary.
It uses RAI_MCP_TOKEN for both adapters. It does not demonstrate paper retrieval, email or LLMs.

For synthetic authorized EML import through REST and idempotent reimport through the actual MCP server:

```sh
pnpm legacy:demo:email
```

This adds a synthetic project and imports the versioned research.eml fixture. It prints only IDs,
category/priority/match and demonstration checks, and verifies missing authorization is rejected.
See [EML imports](platform/email-import.md) for supported MIME, privacy, deduplication and review notes.

For the joint synthetic REST/compiled MCP workflow:

```sh
pnpm legacy:demo:workflows
# Optional separate real OpenAlex retrieval, using only the public synthetic profile:
pnpm legacy:demo:workflows --live
# Review the exact persisted draft using the IDs printed by the demo:
pnpm legacy:drafts:review <project-id> <draft-id>   # reads the review credential from .env.review
# Optional explicit edit before reviewing:
pnpm legacy:drafts:review <project-id> <draft-id> --edit reply.txt
```

The demo uses fixture papers and an offline template, then stops for human review. The terminal
command displays the exact text/hash/version before accepting APPROVE, REJECT or CANCEL. Piped
approval is refused, and the command authenticates only with a separate review credential that
`pnpm legacy:auth:init` writes to the ignored `.env.review` file (read only by `pnpm legacy:drafts:review` and checked against a
SHA-256 kept in `.env`; the REST and MCP servers refuse to start if the secret is in their environment). Proofs are never printed or exposed by REST/MCP. Approval records an internal
decision only. See [workflow review](platform/workflow-review.md) for expiry, transactions and configuration.

To rehearse the engineering chain from a clean checkout without `.env`, a running app or paid keys:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm legacy:demo:rehearsal
# Optional separate anonymous live OpenAlex retrieval using public synthetic inputs:
pnpm legacy:demo:rehearsal --live
```

This requires Docker with Linux containers. It creates disposable PostgreSQL 17 and temporary local
credentials, starts the compiled REST/MCP processes, runs the workflow and negative cases, then cleans
up. An explicitly labeled synthetic human-channel fixture tests internal rejection and replay; it is
not a real human review. It never reads or modifies your `.env` or existing database. Output includes
fixture hashes, runtime, commit, source links, partial status and sanitized checks. See [demo evidence](platform/demo-plan.md).

```sh
curl http://127.0.0.1:3000/health
curl http://127.0.0.1:3000/ready
pnpm legacy:mcp:dev
```

MCP clients launch `node dist/mcp/main.js` from this directory after build with an operator-supplied
environment containing only the selected agent credential, its auth-map entry and required settings.
The review secret is not in `.env`: it lives in the separate `.env.review`, which servers and agents never load,
and both servers refuse to start if it appears in their environment. `.env` only holds its SHA-256, which cannot be
inverted. Keep `.env` operator-owned too, since it holds the agent credential and the database URL. If your `.env`
predates this change, run `pnpm legacy:auth:init --review-only` (see
[migrating an existing .env](platform/workflow-review.md#review-credential-setup-and-migration)).
stdout is protocol only; metadata goes to stderr. The process serves the subject selected by
RAI_MCP_TOKEN. Do not share one authenticated stdio process across users.
legacy:start/legacy:mcp:start use process environment;
legacy:dev/legacy:mcp:dev/legacy:demo:projects load .env (never .env.review).
For compiled REST: node --env-file=.env dist/main.js.

For the whole Compose stack:

```sh
docker compose --profile legacy up --build -d --wait
docker compose --profile legacy exec app node dist/db/migrate.js
docker compose --profile legacy down
```

Ports bind to loopback; a named volume persists PostgreSQL data. Migrations are explicit,
never automatic. /ready checks SELECT 1, not schema or providers. No worker or schedule runs.
Compose is local development; production auth/TLS/scoped DB roles remain future work.

## Paper retrieval

From the repository root, without a running database:

```sh
pnpm legacy:papers:offline "cell segmentation microscopy" 3
pnpm legacy:papers:live "cell segmentation microscopy" 3
```

The live command makes real OpenAlex requests. `OPENALEX_API_KEY` is optional and read only from the
process environment (these commands do not automatically load `.env`). The offline command uses
explicitly synthetic fixtures, never network access. Exit codes: 0 complete, 2 partial, 1 failure.
Results include source links, untrusted text, deduplication/fault counters, mode, retries and measured
usage when available. See [provider contract and validation evidence](platform/openalex.md).
The provider CLI retrieves evidence; REST/MCP Radar additionally applies the deterministic keyword
ranker. Both preserve incomplete retrieval status; successful transport does not mean complete evidence.
See [Radar baseline](platform/radar.md) for scoring, query privacy, limits and the dataset manifest.

## Validation

```sh
pnpm verify
```

The current verify command includes citation and retained legacy checks; see the root README.
The historical validation covered typecheck, lint, format, unit/e2e/security/failure tests,
PostgreSQL integration, the legacy smoke and build. Docker absence fails integration explicitly.
Integration uses real PostgreSQL 17, migration replay, persistence after reconnect, concurrent
version updates, owner predicates, REST/MCP shared state and an actual MCP stdio process.
Default tests use labeled test doubles for provider faults; they do not prove live providers.
legacy:eval:smoke preserves the four synthetic parity cases with zero model tokens/cost;
it makes no citation-review quality claim. The unprefixed eval:smoke now targets citation review.
pnpm format formats sources. db:generate creates reviewed additive migration SQL and metadata;
never edit applied migrations. Coordinate migration numbering before teammate schema work.

See [Sprint 1 audit, ownership and dependencies](platform/sprint-1.md),
[Sprint 2 scope, shared contracts and execution order](platform/sprint-2.md),
[API/contracts](../api-contracts.md), [architecture](platform/architecture.md),
[charter](../project-charter.md), [evaluation](platform/evaluation-plan.md),
[rubric](../rubric-map.md), [failure matrix](../failure-matrix.md),
[threat model](../threat-model.md), [data governance](../data-governance.md),
[demo plan](platform/demo-plan.md), [ADRs](../adr), [CONTRIBUTING](../../CONTRIBUTING.md) and [SECURITY](../../SECURITY.md).
Historical validation: [Sprint 1 closeout](platform/sprint-1-closeout.md).
Current initialization audit and checks: [Sprint 2](platform/sprint-2.md#initialization-validation).
Reserved directories are not implemented features.
