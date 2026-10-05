# RAi — AI Chief of Staff for Research

EECE 503P / 798S Agentic Systems course project, Path A: application-oriented system.
RAi will help principal investigators connect papers, academic email, and collaborators to active projects.

**This pass is groundwork only.** It provides health/readiness, PostgreSQL/Drizzle migrations,
an explicit pg-boss factory, local MCP health, log/trust conventions, synthetic evaluation,
tests, CI, Docker, and design docs. No business workflow, connector, real model, send, or manuscript edit exists.

## Prerequisites

- Node.js 24+; pnpm 10.32.1, pinned in package.json.
- Running Docker Desktop (Linux containers) or Docker Engine with Compose v2.
- Free local ports 3000 and 5432. Testcontainers manages a disposable DB itself.

Install pnpm through your Node manager or `npm install -g pnpm@10.32.1`.
Older Node/incompatible pnpm majors are rejected.

## Host development

```sh
pnpm install --frozen-lockfile
cp .env.example .env
# PowerShell: Copy-Item .env.example .env
```

Choose a disposable local POSTGRES_PASSWORD and replace it in DATABASE_URL too.
Use URL-safe password characters (letters, digits, underscores) for this local Compose setup.
Compose only requires POSTGRES_PASSWORD; host development also requires DATABASE_URL.
Other application fields have validated defaults.

```sh
docker compose up -d postgres
pnpm db:migrate
pnpm dev
curl http://127.0.0.1:3000/health
curl http://127.0.0.1:3000/ready
```

dev and mcp:dev load .env. start uses the process environment; after build use
`node --env-file=.env dist/main.js` for compiled local execution.
/health returns {"status":"ok","service":"rai"}; /ready returns {"status":"ready"} or
503 {"status":"not_ready","code":"DB_UNAVAILABLE"}. Readiness checks SELECT 1, not application schema.

## Entire stack

After copying .env.example and setting POSTGRES_PASSWORD:

```sh
docker compose up --build -d --wait
docker compose ps
docker compose exec app node dist/db/migrate.js
docker compose down
```

App/PostgreSQL ports bind to loopback; data persists in a named volume. Schema migrations are explicit,
never automatic at startup. No Redis, workers, or schedules run. Roles/plaintext DB connections are
local-development assumptions; production needs institutional auth, TLS, and scoped DB roles.
Fresh image/dependency downloads need network access.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:integration
pnpm eval:smoke
pnpm build
# All checks (requires Docker):
pnpm verify
```

test runs unit, e2e adapter, security, and failure checks without Docker. Integration uses PostgreSQL 17
Testcontainers, applies migrations twice, checks a typed DB round trip/API readiness, and starts/stops
pg-boss. Docker absence fails explicitly; no silent skips. CI runs all categories on PRs/main.
API tests use Fastify injection; MCP tests use the official in-memory transport.
Smoke is four synthetic parity cases: evaluation plumbing only, zero tokens/cost.

format applies Prettier. db:generate creates reviewed Drizzle SQL/metadata after schema changes;
commit both, then db:migrate applies them. The only table is an infrastructure probe.

## MCP and documentation

mcp:dev runs stdio with only rai_health. After build, clients launch
`node --env-file=.env dist/mcp/main.js` from this directory. stdout belongs to MCP.
No remote endpoint/private access/auth provider exists. HTTP/MCP/tests call the same pure getHealth.

See [charter](docs/project-charter.md), [architecture](docs/architecture.md),
[rubric map](docs/rubric-map.md), [evaluation plan](docs/evaluation-plan.md),
[failure matrix](docs/failure-matrix.md), [threat model](docs/threat-model.md),
[data governance](docs/data-governance.md), [contracts](docs/api-contracts.md),
[demo plan](docs/demo-plan.md), [ADRs](docs/adr/), and [directory tree](docs/repository-tree.md).
Read [CONTRIBUTING](CONTRIBUTING.md) and [SECURITY](SECURITY.md).
Reserved directories use .gitkeep; they are not implemented features.
