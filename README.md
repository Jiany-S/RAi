# RAi — evidence-based citation review

RAi helps researchers review references and find citation gaps in manuscript drafts.
The current direction is a **ChatGPT plugin with a review skill, MCP tools, and a focused review panel**.
ChatGPT supplies semantic judgments; RAi supplies bounded draft context, scholarly evidence,
revision-bound coverage, and reviewable edits. An OpenRouter adapter supports separate, explicit
API experiments. Researchers control accepted edits; model assessments are proposals.

This is a Path A application project for EECE 503P / 798S. Presentation: **December 5, 2026**.
The approved transition is tracked in [#141](https://github.com/Jiany-S/RAi/issues/141).
It supersedes the CLI-first priority, November 30 deadline, and earlier budget in #75.

## Current direction and evidence

- [Project charter](docs/project-charter.md): user, scope, boundaries, and success criteria.
- [Citation-review architecture](docs/citation-review-architecture.md): host reasoning, tools, state, and interface.
- [Account/project product plan](docs/citation-review-product-plan.md): two entry journeys and the remaining integration work.
- [Owned project intake](docs/citation-project-intake.md): implemented authenticated upload/storage/extraction slice and actual-host acceptance gates.
- [Research basis](docs/citation-review-research.md): error taxonomy, primary research, and operational rules.
- [Evaluation protocol](docs/citation-review-evaluation.md): baselines, splits, metrics, and spending gates.
- [PR disposition](docs/citation-review-pr-disposition.md): what is reused, deferred, or superseded.
- [Validation and team handoff](docs/citation-review-foundation-validation.md): what ran, what remains, and the three assigned next tasks.
- [Course rubric map](docs/rubric-map.md): deliverables and the evidence still needed.

The local foundation is runnable and tested; its integration is tracked in [#142](https://github.com/Jiany-S/RAi/pull/142).
A packaged skill or local MCP process is not evidence
of a working authenticated ChatGPT deployment. Synthetic checks are engineering evidence; no
improvement over a baseline LLM is claimed until the corresponding experiments are reported.

## Citation-review development

Use Node 24+ and pnpm 10.32.1. Install with `pnpm install --frozen-lockfile`.
Start the offline walkthrough with `pnpm demo:review`. For an explicitly enabled public-index
session using the draft's existing `\cite` command, run
`pnpm review:mcp --live --citation-command=cite`; open the loopback panel URL printed to stderr.
The latter sends reference metadata/explicit search terms to Crossref and arXiv, never model calls.
The citation-review development path is intentionally separate from the older PostgreSQL platform.
See [plugin setup and interface contracts](docs/citation-review-plugin.md) for supported commands,
input limits, local review, and the remote deployment gate. It requires no paid model key for host
review. OpenRouter evaluation is explicit, budgeted, and never runs in PR CI.

## Owned project intake development

`pnpm projects:dev` starts the separate authenticated intake server using private `.env` configuration;
after a build, `pnpm projects:start` uses deployment-supplied environment. The portal at `/projects`
and six hosted MCP project tools share a stable managed-identity account and durable PostgreSQL
snapshots/receipts. Portal PDF/source-ZIP upload works independently of native-file downloads, which
default to disabled until the actual host allowlist is verified. No model calls or user AI API key
are required. See [setup, exact limits, processing, and evidence](docs/citation-project-intake.md).

This slice prepares limited text; owned review-run binding, actual ChatGPT OAuth/file handoff,
browser acceptance, PDF semantic review, and connected providers remain open. The local review
commands above and historical platform commands below are separate entry points.

## Earlier platform implementation

The following launch instructions describe the retained Radar, Inbox, and Scout platform.
They are preserved for reproducibility and reusable infrastructure, and are not the citation-review
plugin launch path. Earlier sprint plans and results are historical evidence for those workflows.

[Sprint 3: connected research workspace plan](docs/sprint-3.md) targets October 26–November 15, 2026.
It specifies managed identity, selected sources, browser onboarding and authenticated hosted MCP;
these are planned deliverables, not verified integrations or a public launch.

Collaborator Scout now has owned REST/MCP execution and durable run, step, ranking,
response, presentation and feedback records. See [Scout platform](docs/scout-platform.md)
for configuration and the disposable synthetic replay demonstration (`pnpm demo:rehearsal`).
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
pnpm auth:init
# Edit ignored .env: choose POSTGRES_PASSWORD and match it in DATABASE_URL.
docker compose up -d postgres
pnpm db:migrate
pnpm build
pnpm dev
```

auth:init creates .env from .env.example if needed and generates random local credentials.
It restricts the file to the current Windows user or POSIX mode 0600 before writing secrets.
It refuses to replace existing credentials. Tokens are written only to ignored .env, never stdout.
Do not commit or share them. They authenticate local subjects; no university OAuth is implied.
Private calls fail closed if no credentials are configured. No model/API credential is needed
for project development. Use letters/digits/underscores for this local Compose DB password.

In another terminal, run the synthetic project-only REST → MCP → REST demonstration:

```sh
pnpm demo:projects
```

It creates a persistent synthetic project, reads it through the actual compiled MCP stdio server,
updates it over REST, and lists it. Each run adds a new project; generated IDs/times vary.
It uses RAI_MCP_TOKEN for both adapters. It does not demonstrate paper retrieval, email or LLMs.

For synthetic authorized EML import through REST and idempotent reimport through the actual MCP server:

```sh
pnpm demo:email
```

This adds a synthetic project and imports the versioned research.eml fixture. It prints only IDs,
category/priority/match and demonstration checks, and verifies missing authorization is rejected.
See [EML imports](docs/email-import.md) for supported MIME, privacy, deduplication and review notes.

For the joint synthetic REST/compiled MCP workflow:

```sh
pnpm demo:workflows
# Optional separate real OpenAlex retrieval, using only the public synthetic profile:
pnpm demo:workflows --live
# Review the exact persisted draft using the IDs printed by the demo:
pnpm drafts:review <project-id> <draft-id>   # reads the review credential from .env.review
# Optional explicit edit before reviewing:
pnpm drafts:review <project-id> <draft-id> --edit reply.txt
```

The demo uses fixture papers and an offline template, then stops for human review. The terminal
command displays the exact text/hash/version before accepting APPROVE, REJECT or CANCEL. Piped
approval is refused, and the command authenticates only with a separate review credential that
`pnpm auth:init` writes to the ignored `.env.review` file (read only by `pnpm drafts:review` and checked against a
SHA-256 kept in `.env`; the REST and MCP servers refuse to start if the secret is in their environment). Proofs are never printed or exposed by REST/MCP. Approval records an internal
decision only. See [workflow review](docs/workflow-review.md) for expiry, transactions and configuration.

To rehearse the engineering chain from a clean checkout without `.env`, a running app or paid keys:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm demo:rehearsal
# Optional separate anonymous live OpenAlex retrieval using public synthetic inputs:
pnpm demo:rehearsal --live
```

This requires Docker with Linux containers. It creates disposable PostgreSQL 17 and temporary local
credentials, starts the compiled REST/MCP processes, runs the workflow and negative cases, then cleans
up. An explicitly labeled synthetic human-channel fixture tests internal rejection and replay; it is
not a real human review. It never reads or modifies your `.env` or existing database. Output includes
fixture hashes, runtime, commit, source links, partial status and sanitized checks. See [demo evidence](docs/demo-plan.md).

```sh
curl http://127.0.0.1:3000/health
curl http://127.0.0.1:3000/ready
pnpm mcp:dev
```

MCP clients launch `node dist/mcp/main.js` from this directory after build with an operator-supplied
environment containing only the selected agent credential, its auth-map entry and required settings.
The review secret is not in `.env`: it lives in the separate `.env.review`, which servers and agents never load,
and both servers refuse to start if it appears in their environment. `.env` only holds its SHA-256, which cannot be
inverted. Keep `.env` operator-owned too, since it holds the agent credential and the database URL. If your `.env`
predates this change, run `pnpm auth:init --review-only` (see
[migrating an existing .env](docs/workflow-review.md#review-credential-setup-and-migration)).
stdout is protocol only; metadata goes to stderr. The process serves the subject selected by
RAI_MCP_TOKEN. Do not share one authenticated stdio process across users.
start/mcp:start use process environment; dev/mcp:dev/demo:projects load .env (never .env.review).
For compiled REST: node --env-file=.env dist/main.js.

For the whole Compose stack:

```sh
docker compose up --build -d --wait
docker compose exec app node dist/db/migrate.js
docker compose down
```

Ports bind to loopback; a named volume persists PostgreSQL data. Migrations are explicit,
never automatic. /ready checks SELECT 1, not schema or providers. No worker or schedule runs.
Compose is local development; production auth/TLS/scoped DB roles remain future work.

## Paper retrieval

From the repository root, without a running database:

```sh
pnpm papers:offline "cell segmentation microscopy" 3
pnpm papers:live "cell segmentation microscopy" 3
```

The live command makes real OpenAlex requests. `OPENALEX_API_KEY` is optional and read only from the
process environment (these commands do not automatically load `.env`). The offline command uses
explicitly synthetic fixtures, never network access. Exit codes: 0 complete, 2 partial, 1 failure.
Results include source links, untrusted text, deduplication/fault counters, mode, retries and measured
usage when available. See [provider contract and validation evidence](docs/openalex.md).
The provider CLI retrieves evidence; REST/MCP Radar additionally applies the deterministic keyword
ranker. Both preserve incomplete retrieval status; successful transport does not mean complete evidence.
See [Radar baseline](docs/radar.md) for scoring, query privacy, limits and the dataset manifest.

## Validation

```sh
pnpm verify
```

Runs typecheck, lint, format:check, test (unit/e2e/security/failures), test:integration,
eval:smoke and build. Docker absence fails integration explicitly. CI runs every category.
Integration uses real PostgreSQL 17, migration replay, persistence after reconnect, concurrent
version updates, owner predicates, REST/MCP shared state and an actual MCP stdio process.
Default tests use labeled test doubles for provider faults; they do not prove live providers.
eval:smoke is unchanged: four synthetic parity cases, zero tokens/cost, no RAi quality claim.
pnpm format formats sources. db:generate creates reviewed additive migration SQL and metadata;
never edit applied migrations. Coordinate migration numbering before teammate schema work.

See [Sprint 1 audit, ownership and dependencies](docs/sprint-1.md),
[Sprint 2 scope, shared contracts and execution order](docs/sprint-2.md),
[API/contracts](docs/api-contracts.md), [architecture](docs/architecture.md),
[charter](docs/project-charter.md), [evaluation](docs/evaluation-plan.md),
[rubric](docs/rubric-map.md), [failure matrix](docs/failure-matrix.md),
[threat model](docs/threat-model.md), [data governance](docs/data-governance.md),
[demo plan](docs/demo-plan.md), [ADRs](docs/adr/), [CONTRIBUTING](CONTRIBUTING.md) and [SECURITY](SECURITY.md).
Historical validation: [Sprint 1 closeout](docs/sprint-1-closeout.md).
Current initialization audit and checks: [Sprint 2](docs/sprint-2.md#initialization-validation).
Reserved directories are not implemented features.
