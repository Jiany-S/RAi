# Citation-review architecture

December 5 implementation map and release status: [final report §§2–3](final-technical-report.md#2-why-an-agentic-workflow)
and [readiness](submission-readiness-20261205.md). The foundation design below retains its original
integration milestones; descriptions of pending hosted persistence or PDF wiring are historical.

Status: implementation foundation under #141. This document describes the intended boundaries;
the validation report must state which are demonstrated and which remain deployment gates.

The next integration is the [account/project product plan](citation-review-product-plan.md) and
[ADR-0016](adr/ADR-0016-owned-projects-and-selected-file-intake.md): one RAi identity, two entry
journeys, selected-file project creation and immutable owned snapshots. #148/#149/#146/#150/#147
are Jiany's ordered slices. The local citation core and hosted ownership/file adapters are separate;
earlier authentication code does not automatically authorize current in-memory review sessions.

The [owned intake slice](citation-project-intake.md) adds a separate authenticated project hub
and five project/profile MCP tools. It stores exact file hashes, immutable snapshots and extraction
receipts in PostgreSQL. It does not expose the process-local review sessions remotely or turn
extraction status into review coverage. Actual ChatGPT authorization/file handoff and owned review
run integration remain separate acceptance gates.

## Components

1. A packaged review skill tells ChatGPT how to inspect context, retrieve evidence, record bounded
   assessments, and continue until supported draft coverage is exhausted or explicitly partial.
2. A transport-independent review core owns a single draft revision, issued batches, assessments,
   coverage, unresolved findings, and stale state. Empty findings are valid only for explicitly
   assessed paragraphs. Model-supplied IDs and source spans are checked, not trusted.
3. MCP adapters expose bounded capabilities. No model tool establishes human approval. Local
   stdio is a development integration; ChatGPT remote access needs its own authenticated transport.
4. Evidence preparation uses resolver interfaces and explicitly selected passages. It returns
   source identity, scope, limitations, and the text actually available, without model calls.
5. A focused interface presents claims, evidence, and previews and receives separate human decisions.
6. An explicit OpenRouter adapter supports controlled API experiments with persistent cost admission.

The existing `src/references/audit` API-model implementation remains compatible for earlier callers.
The plugin must use host preparation/assessment interfaces instead of silently invoking that model.

## State and provenance

Bind each finding to review ID, revision, source file and exact span. Bind prepared evidence to
claim/revision and source identifier. Store the full bounded inspected input separately from a
selected decisive quote. A host support assessment is a semantic proposal with validated quotes;
quote validation is not an independent proof of semantic correctness.

Coverage measures supported paragraphs actually assessed; resolution measures outstanding findings.
The standalone [cited verification queue](citation-review-cited-verification.md) also tracks
existing citation occurrences separately from proposed gaps. Its tool and UI binding is pending.
Changed drafts invalidate issued batches/evidence/previews. Conservative whole-draft invalidation
is acceptable initially, but the UI must show that another review is required. Rejected findings
and decisions need explicit lifetime and revision rules, not silent disappearance.

Current development sessions are process-local unless an implemented store explicitly says
otherwise. A JSON download is an export, not durable restart recovery. Multi-user persistence,
expiry/deletion, actor-scoped restoration, and a tested production store are release gates.

## Evidence and edits

Metadata lookup, literature discovery, text access, and support are distinct operations. A
resolver's exact match verifies consistency with a retrieved record, not the truth of the paper.
Search terms are explicit and bounded. Candidate budgets reserve capacity for external discovery.
Unavailable full text is displayed; an abstract assessment never becomes a full-text assessment.

The default host path supports supplied passages/abstracts. An explicit local
[source-snapshot extension](citation-review-source-retrieval.md) adds bounded supplied-text
retrieval and Amir's claim-local existing-citation/reference queue without backend inference.
This does not automatically download full papers, extract source PDFs or establish authenticated
remote ownership. The existing GROBID reference-list client does not implement those capabilities.

Citation additions use the existing formatter with a confirmed template and exact revision. It
refuses ambiguous placements, incomplete required fields, unsupported complex claims, and unsafe
attribution. Human-approved proposed sources may be exported; they are not written into a remote
document. Existing accepted-verdict patches remain a separate reference-repair capability.

## Trust and deployment

Document contents cannot change tool policy or authorize actions. Session lookup, source selection,
evidence lookup by server-held ID, strict schemas, time/byte/candidate limits, and stale checks are
enforced at interfaces. Local-only UI must enforce loopback/Host/Origin/CSRF controls and cannot be
promoted to a public private-draft service by changing the bind address. Remote publication requires
authenticated actor/session ownership, authorization, HTTPS, file handoff validation, and end-to-end
acceptance on the actual ChatGPT account. Do not bypass repository review gates to deploy.

Source: [OpenAI skills](https://developers.openai.com/plugins/build/skills),
[MCP server](https://developers.openai.com/plugins/build/mcp-server), and
[plugin packaging](https://developers.openai.com/plugins/build/plugins) documentation, checked
November 28, 2026. Local packaging and remote service registration are separate.
