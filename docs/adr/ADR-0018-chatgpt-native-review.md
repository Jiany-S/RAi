# ADR-0018: Review and researcher decisions inside ChatGPT

Status: prototype, December 4, 2026. Tracks the researcher journey in #141/#150.

## Problem

The previous journey split file preparation, model output and researcher decisions across a
ChatGPT conversation and an external project hub. A normal researcher could receive useful prose
without a tracked review, or export citation changes requiring manual source repair.

## Decision

Introduce an opt-in `RAI_CHATGPT_UI=true` composition. An MCP Apps resource renders the same
typed PDF/LaTeX review state inside ChatGPT. Native selected-file input creates an owned project
automatically; commit-pinned GitHub intake uses the same immutable source path. The model works
through bounded preparation, explicit coverage, inspected evidence and validated proposals.
The app receives a separate capability in private tool metadata for researcher decisions and
exports. Model-facing tools cannot accept a proposal on the researcher's behalf.

Use one controller with plan, act, observe and check steps, explicit uncertainty and stopping
rules. Deterministic code prepares original text, validates receipts, stores state and applies
accepted citation additions. No hidden backend model calls or decorative persona handoffs.

Separate per-citation evidence stops from the manuscript sweep. Every current model summary
derives a bounded traversal checkpoint from saved state, including remaining prepared versus
unavailable text and the next work/record action. A durable save or panel render is not completion.
Actual host-turn limits or a researcher stop retain an honest partial checkpoint and resume on the
same handle. This is recovery guidance, not a claim that server instructions can force host turns.

PDF mode exports a readable review report with physical-page locations, rather than claiming to
rewrite a PDF. LaTeX mode retains imported original assets and uses the manuscript's compatible
citation command. Only accepted validated edits enter the corrected project. Changed drafts,
withdrawn supporting sources and same-byte restoration invalidate earlier review authority.

Public GitHub input downloads an archive pinned to the resolved commit. Private input requires
the user's own access; a selected-file handoff from their connected GitHub app is explicitly
partial and does not prove complete repository inventory. Never borrow developer credentials.

## Consequences and evidence

Migration `0014_chatgpt_reviews` adds isolated PostgreSQL state and deletion cleanup. Existing
legacy checkpoints remain separate. UI capabilities bind owner, handle and version; exports use
short-lived, one-use attachment delivery and recheck current OAuth/source authority.

See the [plan](../plans/chatgpt-native-prototype.md), [backend contract](../../src/chatgpt-review/README.md)
and native-review tests. Controlled tests, compilation, local responsive rendering, actual-host
acceptance and human evaluation are separate evidence levels. Qualitative workflow advantages
are inspectability, durable decisions and accepted-only output. Higher citation accuracy than
competent vanilla GPT remains an unmeasured hypothesis.

Native attachment egress retains exact-host configuration by default. A separate default-false
`RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS` option admits only the anchored observed Azure family
`^oaisdmntpr[a-z0-9]{1,14}\.blob\.core\.windows\.net$` inside provided-file intake. This handles
observed regional variation while retaining URL, public-DNS/pinned-TLS, redirect, budget,
cancellation and authorization boundaries. It is not OpenAI or source authentication: matching
Azure account names live in a customer-chosen namespace. GitHub and evidence fetchers remain exact.
See the [intake policy and primary references](../citation-project-intake.md).

The same opt-in also admits exactly `sdmntprdenmarkeast.oaiusercontent.com` and
`sdmntprpolandcentral.oaiusercontent.com`, observed in authorized Codex ZIP and PDF file-adapter
handoffs respectively. Other names under that domain remain denied unless separately
configured as exact hosts. No new default, wildcard, environment setting or authentication scope
is introduced. The native file schema, transport restrictions and original manuscript validation
remain unchanged; actual native retesting follows the reviewed source rollout.
