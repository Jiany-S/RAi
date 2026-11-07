# Project charter

## Problem and intended MVP

PIs need to connect incoming papers, academic email, and potential collaborators to active projects,
with grounded relevance and follow-up decisions. RAi is a Path A application-oriented course project.

Research Radar ranks papers against source-backed Project Profiles; Academic Inbox
classifies/prioritizes authorized manual EML, maps projects, and drafts replies for internal review.
Sprint 2 adds Collaborator Scout: it discovers candidates, assesses identity, inspects recent
work and supplied prior-contact evidence, ranks fit, and explains recommendations with source
references and uncertainty. Bounded deterministic and adaptive strategies share guardrails;
durable execution, presentation and feedback records are available through owned REST/local MCP.
The [Sprint 2 closeout](sprint-2-closeout.md) distinguishes shipped behavior from measured quality.
The [Sprint 3 plan](sprint-3.md) specifies further platform work; those items are planned,
not shipped or verified.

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
See [Sprint 1 closeout](sprint-1-closeout.md) for its verified integration/operator evidence
and [Sprint 2 closeout](sprint-2-closeout.md) for the current Scout deliverables and validation.

Sprint 2 supplies controlled synthetic Scout comparisons, real-paper keyword/BM25 pilots and
adversarial/failure coverage. Those task scopes and label limitations stay separate. Real-model
Scout quality and independent expert usefulness remain unmeasured. Later comparisons must report
quality, latency, tokens/cost, retries, errors and escalation, with development choices frozen
before held-out testing; prepared responses and user ratings alone are not verified task outcomes.
