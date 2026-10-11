# Sprint 1 platform validation — 2026-10-10

Baseline: main at be97cf5. Branch: codex/sprint-1-core-platform.
Commands used the repository's portable Node 24.21.0 and pinned pnpm 10.32.1 because the host
defaults were Node 22/pnpm 11. The logical pnpm commands below are the actual package scripts executed.

## Final automated results

pnpm verify completed successfully, running these commands sequentially:

| Command               | Result                                                              |
| --------------------- | ------------------------------------------------------------------- |
| pnpm typecheck        | Passed                                                              |
| pnpm lint             | Passed                                                              |
| pnpm format:check     | Passed                                                              |
| pnpm test             | 34 passed: unit 10, e2e 5, security 9, failures 10                  |
| pnpm test:integration | 7 passed against PostgreSQL 17 Testcontainers                       |
| pnpm eval:smoke       | Four synthetic parity cases passed; zero tokens/cost; plumbing only |
| pnpm build            | Passed                                                              |

Total: 41 tests. Original test files and synthetic evaluation behavior were preserved.
Integration also ran separately before final verification: 7/7 passed.
Final formatting and git diff --check passed after documentation updates.
Original migration 0000, its snapshot and pnpm-lock.yaml have no diff.

Integration executes real SQL and migration replay, source-provenance persistence after pool restart,
foreign-owner read/list/update isolation, concurrent expectedVersion updates, REST/MCP shared state,
pg-boss lifecycle, bounded SQL and the actual src/mcp/main.ts stdio entry point with logs on stderr.
Default provider fault tests are explicitly labeled doubles, not real OpenAlex/LLM integrations.

Automated PR review identified credential file permissions, post-upload client disconnects and
MCP mutation hints. Follow-up regression tests verify owner-only Windows ACLs (POSIX mode 0600
in Linux CI), unchanged credentials on refused rotation, real HTTP disconnect cancellation,
and destructive hints for profile updates/review. The Windows implementation uses the
[OS .NET ACL API](https://learn.microsoft.com/en-us/dotnet/api/system.io.file.setaccesscontrol?view=netframework-4.8.1)
without depending on inherited PowerShell module search paths.
The targeted security/e2e runs passed 9/9 and 5/5 before the final full verification.

## Review follow-up — 2026-10-11

Amir identified that an update cancelled during its awaited ownership lookup could still start a
repository write after the lookup resumed. The service now rechecks its AbortSignal immediately
before repository.update. Two regression cases hold the ownership lookup, cancel or time out the
operation, then release the lookup and verify that no write starts and the stored project is unchanged.
Both cases failed against the previous service implementation and passed with the fix.
This does not roll back a database write that had already started before cancellation.

Full pnpm verify passed on Node 24.21.0 / pnpm 10.32.1: typecheck, lint, formatting, 36 default tests,
seven real PostgreSQL integration tests, four unchanged synthetic parity cases and build. Total: 43 tests.
The first full run could not execute integration because Docker was stopped. Starting Desktop reproduced
the stale inference-socket crash. Preserved its runtime directory as
run.rai-stale-20261011-192611, recreated run and restarted Desktop; Linux Engine 28.4.0 responded.
No Docker data reset was performed. The successful full run followed that recovery.

The three prior automated review threads were answered with their implementation/test evidence and
resolved. Independent teammate review of this follow-up remains separate from automated validation.

## Executed development path

- pnpm db:generate --name=projects: generated additive migration 0001 and metadata.
- pnpm auth:init: generated a local subject/token in ignored .env; no token printed or committed.
- docker compose up -d --wait postgres: healthy.
- pnpm db:migrate: passed against the local Compose database.
- Launched node --env-file=.env dist/main.js.
- pnpm demo:projects: passed REST create → actual compiled MCP read → REST update → REST list.
  Synthetic project 3b46671c-1ef2-48a6-83e4-1d04a949c00f reached version 2.
- HTTP /health and /ready both returned 200 with their expected JSON.
- docker compose build app: passed, including fresh locked dependency installation and TypeScript build.
- docker compose up --no-build -d --wait: app and postgres both healthy.
- docker compose exec app node dist/db/migrate.js: passed.
- pnpm demo:projects passed again against containerized REST and host MCP.
  Synthetic project c10d6224-0746-46af-af56-040745733bdb reached version 2.
- Containerized HTTP /health and /ready both returned 200. The temporary host REST process was
  stopped; the Compose app and database are left running at loopback ports 3000/5432.

Portable runtime invocation used in this workspace (the .tools directory is ignored):

```powershell
$taskRuntime = Join-Path (Get-Location) '.tools\node-v24.21.0-win-x64'
$env:PATH = "$taskRuntime;$env:PATH"
& "$taskRuntime\node.exe" .tools/pnpm/node_modules/pnpm/bin/pnpm.cjs verify
```

Initial baseline integration could not run while Docker was unavailable. Docker Desktop failed on
a stale Windows inference socket. Preserved C:\Users\jijos\AppData\Local\Docker\run as
run.rai-stale-20261010-165510, recreated the runtime directory, and restarted Desktop.
docker version then confirmed Docker Desktop 4.47.0 / Linux Engine 28.4.0.
No images, volumes or WSL distributions were reset/deleted.
Early development checks found lint import-style issues and a test logger-fixture assertion; both
were corrected before the final successful verification. No failed check is counted as a pass.

## Scope limits and next evidence

No live OpenAlex request, real EML parser/duplicate ingestion, Radar ranking, pretrained model call,
offline template implementation or transactional approval is included in this platform PR.
Generic error/deadline/output tests do not prove connector retries, model fallback or replay protection.
Those tests and the full seeded chain remain dependencies in issues #4–#8.
No annotated research performance, held-out improvement or grading credit is claimed.
GitHub CI is separate evidence; check the PR run rather than inferring it from local results.

## Changed files

The feature branch changes these files (the two .gitkeep entries are removed):

```text
.env.example
.github/workflows/ci.yml
CONTRIBUTING.md
README.md
docker-compose.yml
docs/adr/ADR-0002-postgresql-project-profile.md
docs/adr/ADR-0003-mcp-adapter.md
docs/api-contracts.md
docs/architecture.md
docs/data-governance.md
docs/demo-plan.md
docs/evaluation-plan.md
docs/failure-matrix.md
docs/project-charter.md
docs/repository-tree.md
docs/rubric-map.md
docs/sprint-1-validation.md
docs/sprint-1.md
docs/threat-model.md
evals/fixtures/project-profile.json
package.json
scripts/demo-projects.mjs
scripts/init-local-auth.mjs
src/app.ts
src/composition.ts
src/db/client.ts
src/db/migrations/0001_projects.sql
src/db/migrations/meta/0001_snapshot.json
src/db/migrations/meta/_journal.json
src/db/repositories/.gitkeep
src/db/repositories/projects.ts
src/db/schema/projects.ts
src/domain/context.ts
src/domain/errors.ts
src/domain/project-profile/.gitkeep
src/domain/project-profile/contracts.ts
src/domain/project-profile/repository.ts
src/domain/project-profile/service.ts
src/http/routes.ts
src/main.ts
src/mcp/auth/README.md
src/mcp/main.ts
src/mcp/server.ts
src/observability/logger.ts
src/observability/metrics.ts
src/observability/operation.ts
src/platform.ts
src/security/auth.ts
src/security/config.ts
src/workflows/contracts.ts
tests/e2e/projects.test.ts
tests/failures/platform.test.ts
tests/helpers/platform.ts
tests/integration/projects.test.ts
tests/security/projects.test.ts
tests/security/local-auth.test.ts
tests/unit/projects.test.ts
```
