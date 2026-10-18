# Project charter

## Problem and intended MVP

PIs need to connect incoming papers, academic email, and potential collaborators to active projects,
with grounded relevance and follow-up decisions. RAi is a Path A application-oriented course project.

Sprint 1 target: Research Radar ranks papers against source-backed Project Profiles; Academic Inbox
classifies/prioritizes authorized manual EML, maps projects, and drafts replies for internal review.
Collaborator Scout is later work: it researches
candidates, resolves identity, checks recent work/prior contact, ranks fit, explains, and drafts outreach.

Scout is the primary agentic workflow: evidence gaps inform the next allowed tool; ambiguous identity
or uncertainty triggers bounded iteration/handoff. Radar/Inbox may combine fixed pipelines and
model decisions. Consequential actions always require explicit human approval.

## Explicit MVP non-goals

- Slack integration.
- Autonomous sending/external communication.
- Autonomous manuscript editing.
- Full Microsoft 365 production integration.
- Graph database/full research graph.
- Multi-agent architecture.
- Broad "general professor assistant" scope.

## Acceptance and success

The platform now persists source-backed projects and exposes owned REST/local MCP operations.
Health/readiness, the queue factory, synthetic evaluation, tests, Docker and CI are preserved.
Amir's OpenAlex/EML and Jad's Radar/pretrained drafting/internal review are integrated through
production composition. Drafts, proofs and decisions persist transactionally; review uses a separate
authenticated interactive CLI. Offline and separately executed live OpenAlex rehearsals exercise
actual REST/MCP with disposable PostgreSQL. Pretrained configuration is optional; templates are an
explicit mode. See the closeout report for actual operator-review evidence and submission work.
No real-model quality result is claimed. No send or document-edit capability exists.
Sprint 1 excludes a dashboard, OAuth, remote MCP deployment, training and cascade optimization.
See sprint-1.md for verified assignments, implementation order and integration evidence.

Later success needs baseline/held-out comparisons and adversarial/failure evidence. Report quality,
latency, tokens/cost, retries, tool/agent errors, and escalation. Set thresholds before held-out testing.
