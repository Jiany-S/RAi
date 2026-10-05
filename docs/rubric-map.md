# Rubric map

Interfaces are not evidence of production security, agent quality, or earned bonus credit.

| Grading area                       | Repository evidence now                                                   | Later evidence                                                      |
| ---------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Idea/problem/agentic justification | charter, architecture, ADR-0008                                           | PI scenarios, adaptive Scout benefit                                |
| Agent performance/evaluation       | strategy/evaluation contracts, synthetic smoke, evaluation plan           | Held-out keyword/embedding/Jev/LLM/cascade comparisons, uncertainty |
| AgentOps/observability             | IDs, Pino privacy, telemetry contracts                                    | Traces, latency/tokens/cost/retries, tool/agent errors, handoff     |
| Reliability/QA/security            | unit/integration/e2e/failure/security tests, failure matrix, threat model | Provider fault/injection/ambiguity/replay and fallback tests        |
| Software engineering               | strict TS, DI, Drizzle, official MCP, ADRs, lint/format, CI               | Reviewed contracts/features and regression evidence                 |
| Demo/poster                        | demo plan                                                                 | Source-backed agentic run, approval, quality/cost metrics           |
| Documentation/reproducibility      | README/CONTRIBUTING/SECURITY, data/API docs, lockfile, Docker             | Dataset manifests and clean-machine experiment reproduction         |
| Possible engineering bonus         | job/strategy/adapter foundation                                           | Measured durable idempotency, useful MCP, cost-aware cascade        |

CI runs locked install/typecheck/lint/format/all test categories/smoke/build.
pnpm verify reproduces checks; future results must name versions and include failures.
