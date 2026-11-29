# ADR-0016: One RAi identity, owned projects and selected-file intake

Status: planned implementation under #143; user journeys requested November 28, 2026.
Hosted acceptance is pending. Complements ADR-0015 and retains ChatGPT as the reasoning host.

## Context

Researchers should connect selected projects once, ask ChatGPT about them, or select a PDF in
ChatGPT and let RAi create a project. The current local review adapter has no hosted ownership or
durable file handoff. The older project DTO requires profile facts not established by a new upload.

## Decision

Use one RAi identity across the thin project hub and ChatGPT OAuth connection. Source providers
are separate connections. Derive ownership from validated credentials and stable internal IDs,
never model-supplied owners or email equality. Reuse narrow reviewed identity/HTTP/DB/document
boundaries from earlier PRs.

Add minimal citation-project shells without invented profile facts; prefer additive storage and
explicit legacy links. One shared intake service handles selected uploads and later connected
snapshots. Stage/validate bytes, atomically associate owner/project/source/snapshot/job, and
deduplicate retries. Preserve extraction provenance and immutable source identity.

Expose bounded profile/project/import/status/retrieval capabilities. Requested project creation is
an accurately annotated application write; it does not authorize manuscript corrections. PDF mode
provides location-linked guidance. Editable source changes require a linked source snapshot and
the established researcher decision boundary.

Keep onboarding outside the eight-tool API semantic evaluator initially; it receives frozen
authorized snapshots. Test account/import journeys separately. Do not bypass context or cost gates.

Prioritize identity/catalog, selected-file import, PDF guidance and shared review UI. Add one
read-only GitHub/Overleaf route later; source ZIP is part of shared intake. Refresh explicitly and
show the actual source revision. Two-way editor sync, billing, a full writing platform and a
second inference backend remain outside this slice.

## Consequences

Projects, snapshots, import status and saved reports/decisions survive restart. The single-instance
MVP may mark an active review interrupted and start a fresh run from its snapshot; exact mid-batch
resumption requires a tested durable core adapter. Test identity isolation, retries, partial
extraction, late-job ordering, deletion/revocation, stale decisions and actual client behavior.

Provider setup, storage/deployment, schemas and migration allocation need implementation review.
Do not assume self-service Sign in with ChatGPT, unrestricted attachment access, a production
Overleaf Git host, or inherited citation ownership from older authentication code.
The [product plan](../citation-review-product-plan.md) defines journeys, issue order and evidence gates.
