# ADR-0003: MCP as adapter, not workflow runtime

- Status: Accepted
- Date: 2026-10-05

## Context

Core must run from tests, CLI, jobs, and APIs.

## Decision

Official MCP SDK only in adapter; local health tool calls pure getHealth.

## Consequences

Transport/auth outside core; remote deployment deferred.

Sprint 1 update (2026-10-10): local project tools call the same independent platform service
as REST. A trusted launch credential selects a fixed actor; tool input cannot supply identity.
Workflow adapters use shared contracts and return unavailable until teammate implementations are
installed. stdout remains protocol-only; metadata logs go to stderr. No send tool exists.

Review if scope or measured evidence changes. See the charter, architecture, evaluation plan and threat model.
