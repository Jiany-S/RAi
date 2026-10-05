# Project charter

## Problem and intended MVP

PIs need to connect incoming papers, academic email, and potential collaborators to active projects,
with grounded relevance and follow-up decisions. RAi is a Path A application-oriented course project.

Later MVP: Research Radar ranks papers against source-backed Project Profiles; Academic Inbox
classifies/prioritizes email, maps projects, and drafts approved replies; Collaborator Scout researches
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

This pass implements repository groundwork only: health/readiness, DB/MCP/jobs factories, telemetry/
security conventions, synthetic evaluation, tests, Docker/CI, and design evidence. No Gmail,
OpenAlex, Semantic Scholar, Overleaf, Jev, real model call, or business workflow is included.

Later success needs baseline/held-out comparisons and adversarial/failure evidence. Report quality,
latency, tokens/cost, retries, tool/agent errors, and escalation. Set thresholds before held-out testing.
