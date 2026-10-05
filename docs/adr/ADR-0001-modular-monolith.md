# ADR-0001: Modular monolith over microservices

- Status: Accepted
- Date: 2026-10-05

## Context

The course MVP needs boundaries without distributed overhead.

## Decision

One TypeScript/Node modular application with injected dependencies.

## Consequences

Simpler tests/transactions/traces; review boundaries; split only for measured need.

Review if scope or measured evidence changes. See the charter, architecture, evaluation plan and threat model.
