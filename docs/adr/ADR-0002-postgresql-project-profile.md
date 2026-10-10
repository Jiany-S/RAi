# ADR-0002: PostgreSQL Project Profile over research graph

- Status: Accepted
- Date: 2026-10-05

## Context

Project context needs grounded facts, not a universal graph.

## Decision

PostgreSQL primary with relational source-backed Project Profiles; no graph database.

## Consequences

One dependency supports pg-boss. Initially only a probe table existed.

Sprint 1 update (2026-10-10): migration 0001 adds owner-scoped project rows with UUIDs,
timestamptz fields and a versioned JSONB profile snapshot. Each fact has source provenance.
Whole-profile updates use an atomic owner/id/version predicate; the owner/id index supports paging.
JSONB keeps this small snapshot consistent without requiring a graph or many fact-table joins.
Email/draft schemas remain coordinated follow-up migrations.

Review if scope or measured evidence changes. See the charter, architecture, evaluation plan and threat model.
