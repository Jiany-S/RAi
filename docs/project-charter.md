# Project charter

## User and problem

Researchers preparing a manuscript must check citation identity, support, attribution, coverage,
and formatting across a draft, bibliography, search indexes, and cited papers. This fragmented work
is slow and can leave plausible but unsupported references or uncited borrowed contributions.
RAi is a Path A application-oriented course project for researchers revising LaTeX manuscripts.
It pairs a structured ChatGPT review with an evidence and approval interface and compares that
workflow with a competent general LLM reviewer.

A published revision illustrates the task. The authors of ID10M-JAM requested a correction
after omitting one relevant work from a related-work citation group. Review of this paragraph
requires checking the scope of the new reference and preserving the group's valid citations.
[CitationR](https://aclanthology.org/2024.lrec-main.1196.pdf) found reviewer-identified missing
citations in 7,528 of 21,598 ICLR and NeurIPS submissions (about 35% in that collection).
The observed rates of citation gaps and review time for RAi's intended users are separate
evaluation questions. [Published author correction](https://github.com/acl-org/acl-anthology/issues/10007).

## Current scope

The November 28 direction in [#141](https://github.com/Jiany-S/RAi/issues/141) supersedes the older
general research-assistant charter and CLI-first reference-checker scope. Presentation is December 5.
Total shared project spending must remain below USD 100, including earlier costs. The currently
authorized OpenRouter allocation is USD 11; it is a ceiling, not a spending target.

The initial editable input is a selected LaTeX project and bibliography. Review covers supported
prose in the selected root/includes and reports unsupported or uninspected material explicitly.
Findings distinguish identity/metadata problems, absent or incomplete support, missing citations,
missing credit, indirect attribution, and broader literature omissions. These are separate tasks;
the first release must label its actual coverage rather than imply equal support for every category.

The November 28 [account/project plan](citation-review-product-plan.md), tracked in #143, adds a
thin RAi account/project hub shared with ChatGPT. Users may select a connected project or request
review of a selected ChatGPT upload that creates an owned project. PDF is planned review-only
input; LaTeX/source-ZIP can retain editable-source proposals. Selected-file intake, hosted identity,
durable ownership and a read-only source connector remain implementation gates, not current features.

## Agentic justification and boundaries

The LLM interprets paragraph context, citation purpose, claim scope, and evidence. It chooses
queries and escalates uncertainty. Deterministic components parse, resolve records, validate spans,
track coverage, enforce limits, and prepare edits. A model proposal cannot approve a change.
The researcher inspects evidence, accepts/edits/rejects, and controls exported changes.

ChatGPT host review has no implicit backend inference. The API evaluation runner is a separate
strategy over shared interfaces; it does not measure ChatGPT product behavior by itself.
Sources and manuscript text are untrusted data. Access failure is not contradiction or fabrication.
No unverified metadata, fabricated passage, or stale revision may become an accepted patch.

## Acceptance and evaluation

A technically competent person must reproduce a draft-to-review-to-preview/export flow, coverage
tracking, stale-edit rejection, and documented failure cases. The UI shows the claim, location,
reason, inspected evidence/scope, proposed correction, and remaining decision. Scanning completion
and resolution are separate. After accepted edits, recheck coverage and unresolved findings.

Measure gap precision/recall, supported-suggestion precision, support judgment, formatting/patch
correctness, retrieval coverage, review time, acceptance/edit/rejection, latency, failures, and cost
per successful task. Freeze prompts, data splits, settings, and budget before held-out testing.
Synthetic tests and source-index success rates do not demonstrate manuscript-review quality.

The final submission includes implementation, interface, evaluation/results, traces, failure matrix,
lightweight threat model, architecture/API documentation, reproducibility instructions, technical
report, poster, and live demo with realistic failures. See [rubric map](rubric-map.md).

## Scope deferred

Full standalone SaaS, browser-history collection, a custom browser extension, direct Overleaf
writeback, model training, multi-agent product architecture, calibrated fabrication probability,
and healthcare applications are outside this foundation. Preserve relevant older work without
expanding the current product around it. The missing-citation workflow is central, not a stretch.
