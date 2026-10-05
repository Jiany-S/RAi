# Architecture

TypeScript/Node 24 modular monolith; PostgreSQL primary storage and persistent pg-boss jobs.
Project Profiles use source-backed relational facts; there is no research graph.
MCP is an adapter, not a workflow runtime.

## Current call paths

Fastify /health → pure getHealth; local MCP rai_health → the same getHealth.
Fastify /ready → injected ReadinessProbe → bounded Drizzle/PostgreSQL SELECT 1.
Tests and synthetic eval call independent functions directly.

main validates config before constructing Pino, pool, and Fastify. DB outages keep liveness available
and produce 503 readiness. SIGINT/SIGTERM close HTTP then pool with a hard deadline.
Startup does not migrate schema or run jobs. MCP has a separate stdio entry point using the
official pinned SDK v1; upgrading its major is an adapter review, not a core change.

## Ownership and dependencies

| Module                   | Responsibility                                                     | Status              |
| ------------------------ | ------------------------------------------------------------------ | ------------------- |
| domain                   | Project facts, papers/email/collaborators, approval/run invariants | Reserved            |
| workflows                | Bounded coordination of decisions/tools/humans                     | Reserved            |
| decisioning              | Common strategy interface; keyword/embedding/Jev/LLM/cascade later | Contract            |
| connectors               | Provider-specific email/academic/document/GitHub adapters          | Reserved            |
| mcp / app                | Validated transport calls into independent functions               | Health only         |
| jobs / db                | Explicit queue factory, bounded pool, reviewed migrations          | Infrastructure only |
| observability / security | IDs, telemetry, log privacy, config, trust conventions             | Foundation          |
| evals                    | Generic records and deterministic synthetic smoke                  | Plumbing only       |

Future direction: adapters → workflows → domain/contracts. Inject provider/clock/storage dependencies;
core remains callable from tests, CLI, jobs, and APIs without transport/provider libraries.

## Memory, tools, human control

Future profiles need provenance, source, freshness, and review; model explanation is not evidence.
Scope memory/tools to an authenticated PI/project. External content/model output stays untrusted.
Future approvals bind actor/project/action/content hash, expiry, and consumed state. No autonomous
send/manuscript edits. Scout must have step/time/cost budgets and stop/escalation rules.

## Operations

Readiness bounds connection/query/statement timeouts; no health retry loop. Jobs/connectors later
need explicit transient-fault classification, retry limits, dead letters, and business idempotency.
Run IDs identify executions; correlation IDs connect them. HTTP bounds correlation headers and
generates fresh internal request IDs. Telemetry interfaces support latency, tokens/USD cost,
retries and tool/agent errors; no real model or telemetry backend exists.
Compose is local, not production: institutional auth/TLS/token vault/scoped DB roles are deferred.
