# One-researcher citation pilot

Status as of December 3, 2026: kit available; enrollment, consent, source preparation and condition
freezing remain pending. No participant, first outputs, human decisions, elapsed times or native
acceptance have been recorded for this pilot. This protocol is separate
from the frozen nine-attempt retrieval study.

The [separate native engineering journey](../citation-review-source-development-results.md)
used developer-prepared evidence and scripted browser decisions. It is not a participant run.
The blank record's preparation fields remain empty until actual enrollment and observation.

## Prepare before dispatch

1. The study lead enrolls one authorized researcher with an unfinished, non-healthcare LaTeX
   section. Use [the consent worksheet](consent.md) before collecting or transferring any content.
   Select one reachable TeX path and inclusive line range, with whole paragraphs, an accessible
   bibliography and the citation command the draft already uses.
2. Freeze the exact original draft, section range and bibliography, plus a small set of works
   the researcher can permit both chats to inspect. Record hashes, identifiers, versions, source
   scope and access basis in a private copy of [the blank record](record.json). Use a naturally
   missing or questionable citation, a no-change control, and a material uncertainty if the
   researcher identifies these during enrollment. Keep their exact locations, rationale and
   known acceptable alternatives in evaluator-only notes made before model output.
3. Stage reviewer input separately with only the original files, scope, permitted source
   representations and common instructions. Check effective access so neither chat, its connected
   drives, nor either reviewer packet can read evaluator notes or the other output. Record the
   comparison's start time, profile and catalog, visible model/settings, order and common stop
   rule before sending a prompt. Keep prior edits, approved reference keys and gold out of inputs.
4. Run in two fresh native ChatGPT chats with the same visible model/settings, original selected TeX
   project, and permitted source material. Give both the [common prompt](prompt.md). Enable RAi in
   one chat and append only the tool and portal instructions from that file. Disable RAi in the
   ordinary ChatGPT chat. Flip a coin to assign the run order and record it. Preserve the resulting
   order effect in the interpretation even if only one mode has working onboarding.

### Source preparation and onboarding

For the supplied-text route, the current portal accepts a manuscript ZIP containing the technical
`rai-sources.txt` snapshot. It does not prepare that snapshot from normal paper PDFs. PDF draft
intake and bounded reading are separate from adding papers as evidence. Record this limitation
and the operator/developer assistance; do not describe the bundle as self-service source upload.

Before a supplied-text run, the researcher and operator must:

1. Select permitted original papers and versions, with their bibliographic identities.
2. Extract and check exact bounded text, recording original/projected hashes, locators and limits.
3. Have the operator validate the strict snapshot and package `rai-sources.txt` with the original
   TeX/BibTeX ZIP, preserving its source bytes and paths.
4. Supply the same inspectable text, identities and scopes to the ordinary arm, upload the RAi
   bundle to the correct owned project, and check intake limitations before dispatch.

Record who performed each step, help required, failed attempts and whether the researcher could
repeat it without a developer. Shared material preparation has its own timing. RAi-specific
packaging is part of RAi onboarding; record its duration as a subset without adding it twice.
Ordinary file preparation/attachment belongs in that arm's onboarding. Unknown preparation time
stays unknown. A prebuilt developer packet cannot be treated as zero setup time or proof of
researcher self-service. Keep participant task/decision time separate from all preparation.

### Public metadata/abstract option

For the current public evidence route, use records with identifiable Crossref/arXiv metadata and
actual public abstracts. Before dispatch capture the exact permitted abstracts and metadata that
the researcher supplies to both chats. Enable the existing public adapter only when explicitly
authorized. Limit RAi queries to the supplied identifiers or paper titles. Both chats may reason
from the same files. An RAi preview additionally requires an identity and quote validated by its
configured adapter. Record any differences between the common snapshot and the adapter response.
Treat failed access, extra material, unavailable versions and differences in inspection granularity
as part of the result. If same-source access cannot be established, retain both runs as a practical
workflow observation and leave the matched comparison unproven. Do not route private papers
through arbitrary URLs. Pin the actual configured profile, source access and native catalog
before dispatch; the supplied-source 20-tool profile and public metadata option are distinct.

### Stop and retain

Use one task request per arm and allow up to 15 minutes from dispatch to the first substantive
final task report or stop in each. A report counts even if partial or invalid. A progress message
does not end the timer. Allow only format-neutral clarification about the exact files, source
permissions or scope, using identical information if needed. Retain all first-response bytes,
including earlier progress, the first report, visible tool actions, warnings, partial results,
timeout or blocked sign-in. Record the first report's capture time and SHA-256 before validation,
transcription or normalization. Hash the original bytes when the client exposes them, or the
directly saved visible capture as-is. Save any active partial RAi guidance. A retry after a
failure belongs in a separately labelled run. For ordinary ChatGPT, retain the first exact TeX/BibTeX proposals as files
if actually provided or transcribed unambiguously by the operator. Keep that transcription and
the original first answer together and record operator time. Never add an inferred correction.

## Decide and record

The primary outcome is a researcher-acceptable completed citation task on the first attempt.
Record **acceptable as delivered**, **not acceptable**, **partial**, or **blocked** before any
repair. Report a researcher-repaired outcome separately. Record edits, time, additional sources
and unapplied items so manually completing an unusable proposal does not count as first-attempt
success. A completed task must meet all of the following criteria.

- The confirmed material citation need has an appropriate, grounded change at the intended
  location. The inspected source and version support precisely what the citation would warrant.
  Equivalent legitimate sources and placements count.
- Original wording and valid attribution are preserved where changes are unnecessary. There is no
  serious unsupported addition, fabricated identity or unjustified upgrade from a bounded example
  to prevalence or a guarantee.
- Material unsupported clauses and uninspected scope remain explicit. Leaving a predeclared
  unavailable question open can be acceptable if the available task is otherwise complete.
- The researcher can act on the proposed source changes. Each inserted citation key has the
  intended bibliography entry in the proposed or original source. A missing or unusable change
  is visible, even if the prose answer is helpful.

Independently record the deterministic checks: issued and assessed paragraphs, accepted-only
edits, exact source placement and key linkage, output file availability, and stale or refused
actions. An exact quote, a successful download and a passing source compile do not decide the
researcher's semantic outcome.

When feasible, have the lead create two scope-matched output packets with random labels, the
same format and common source context. Keep raw outputs and label mapping private. Let the
researcher first judge each masked proposal against the frozen criteria, recording any signs
of unmasking. Then reveal the mapping and record actual accept, edit or reject decisions with
reasons. For RAi, the researcher makes accepted/rejected decisions in their own signed-in
portal. An edit to a proposed correction is made on their own copy and recorded separately
as edited. For ordinary ChatGPT, preserve the actual applied or declined changes. A fixture
approval, a model label, or a coordinator's transcription does not count as a decision.

Record onboarding/setup, first-answer wall time, and researcher inspection/decision time
separately. Observer timing and participant timing should say who measured them. The repeated
section creates learning and possible carryover, so sequential timings are descriptive. One
person and one section cannot establish a product-wide quality or speed advantage.

Record the ordered request → visible tool or file action → inspected version/scope → research
decision → final artifact/status trace with timestamps where available. Use hashes or private
references for sensitive content. Retrieve native token counts or cost only when exposed by the
environment. Record unknown fields as unknown and identify the source of any observed values.
Do not infer subscription dollars from a token estimate. This pilot authorizes no paid API calls.
