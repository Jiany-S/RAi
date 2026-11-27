# ADR-0015: Host-driven citation review with explicit API evaluation

Status: accepted product direction under #141, November 28, 2026; deployment acceptance pending.

## Context

RAi's main user problem is manuscript citation review and addition. The existing audit calls a
backend model for scanning and support. Connecting that factory to ChatGPT alone would still
incur backend inference and would not teach the host a dependable whole-draft workflow.
The course requires justified agentic/deterministic/human boundaries, a workflow-specific UI,
observability, failure/security analysis, and credible empirical evidence.

## Decision

Package the review procedure as a skill. Expose bounded draft batches, evidence preparation,
assessment recording, reports, and edit previews through MCP. Let the ChatGPT host produce semantic
proposals. Keep human decisions outside model tools. Track coverage independently from findings
and resolution. Bind findings/evidence/previews to the draft revision and reject stale requests.

Retain the API-model strategy and add an explicitly configured OpenRouter adapter for controlled
experiments over shared interfaces. Use no paid inference in CI. Enforce persistent project-wide
cost admission and represent uncertain usage honestly. Avoid a second product/platform rewrite.

## Consequences

The first runnable path can be local stdio plus a loopback review panel. It is not an authenticated
remote ChatGPT service. Durable user-scoped review storage, HTTPS/auth/file handoff, and an actual
ChatGPT acceptance run remain explicit gates. Existing PostgreSQL and identity infrastructure may
be reused only when actually wired and tested. No new migration is required for this local slice.

The skill, tool schemas, and API runner must be versioned together. Model-authored quotes are
validated for provenance, but interpretation still needs evaluation and human oversight. The
contribution is measured workflow value, not an unsupported first-system claim.
