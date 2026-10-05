# ADR-0003: MCP as adapter, not workflow runtime

- Status: Accepted
- Date: 2026-10-05

## Context

Core must run from tests, CLI, jobs, and APIs.

## Decision

Official MCP SDK only in adapter; local health tool calls pure getHealth.

## Consequences

Transport/auth outside core; remote/private tools deferred.

Review if scope or measured evidence changes. See the charter, architecture, evaluation plan and threat model.
