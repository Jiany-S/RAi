# Pending PR disposition for the plugin foundation

**Historical November 28 analysis.** The November 29 consolidation in #174 and
[the current audit](repo-consolidation.md) supersede the instructions below to keep old PRs open.
Branches and provenance remain preserved, including unique code explicitly deferred. Use
[the delivery plan](delivery-plan.md) and #141 for the active backlog and current merge gates.

Reviewed against the November 28 direction in #141. Presentation: December 5. This is a scope and
dependency decision, not a blanket approval of every line in the open PRs. Keep authorship/history
and exact prerequisite SHAs. Integration on a feature branch is not a main-branch merge.

Foundation base: #139 at `71a33fb4e1e7af6f270389f16023ca7ec8a64a26`, containing parser, resolver,
matcher, model, support, and audit dependencies. Some newer dependency heads contain follow-up fixes.
Review and test those before integrating. Do not blindly merge all open branches.

| PR                                         | Decision                                 | Reason and remaining work                                                                                           |
| ------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| #117 Crossref/interface                    | Merged through normal gates              | Bounded metadata identity checks; not a semantic support verdict                                                    |
| #118 BibTeX                                | Merged through normal gates              | Lossless parsing/edit primitives, plus current parser tests                                                         |
| #121 OpenAlex/Semantic Scholar             | Integrate reviewed follow-up fixes       | Corrected dispatch pacing and recorded fixtures; live availability remains separate                                 |
| #122 record matcher                        | Reuse                                    | Field-level identity evidence; a match is not proof of claim support                                                |
| #123 model adapter                         | Retain as API strategy                   | Add isolated OpenRouter adapter; no backend models from host review                                                 |
| #124 LaTeX locator                         | Merged through normal gates              | Source/include spans and conservative insertion; report unsupported material                                        |
| #125 arXiv / #126 DBLP                     | Reuse                                    | Existing resolution dependencies and bounded provider access                                                        |
| #128 injection / #129 blinding             | Retain for evaluation follow-up          | Useful controlled tests; not proof of natural missing-citation performance                                          |
| #130 first papers / #134 parser acceptance | Retain for data follow-up                | Corpus provenance and parser evidence; access/license/labels need explicit use                                      |
| #131 GROBID                                | Defer from editable draft path           | PDF reference reports; not whole-draft claim review or automatic full-text reading                                  |
| #132 patch writer / #136 batching          | Retain for reference-repair follow-up    | Do not duplicate accepted-verdict repair; additions use existing formatter                                          |
| #133 paper resolution                      | Integrate reviewed latest dependencies   | Cache/index provenance and lookup pacing; not-found is distinct from unavailable                                    |
| #135 scorer                                | Retain and adapt                         | Useful scorer/coverage/location contracts; needs actual experimental outputs                                        |
| #137 support judge                         | Reuse validators; keep API mode explicit | Abstract support and exact quotes; not full-text verification                                                       |
| #138 citation swaps                        | Defer from first addition workflow       | Advisory feature; validate separately before recommending replacements                                              |
| #139 audit tools                           | Adapt as foundation                      | Host reasoning, whole-draft coverage, discovery capacity, and interface wiring                                      |
| #140 eval harness                          | Retain; do not import entire stack now   | Freeze/leakage/control machinery; approximately 17k added lines relative to #135 includes unrelated generation work |

No component should be dropped solely because it was authored for an earlier scope. The
unconditional calibrated-fabrication dependency in #106 and novelty claim in #105 are superseded:
metadata non-discovery is not fabrication, and manuscript verification tools already exist.

## Earlier platform and research-redirection PRs

#51–58 and #68–74 concern identity, selected documents, synchronization, and the earlier workspace.
Retain them for targeted reuse and their own acceptance; do not merge the entire stack to obtain a
local citation panel. A private hosted plugin needs selected authenticated transport/identity work,
with current security review. Historical green CI does not establish current deployment readiness.

#67 and related opportunity-discovery issues describe a different research direction. They are
superseded as the current product vision; preserve them as history rather than spending this week
implementing that workflow. Old Scout/Inbox/Radar results cannot become citation-review results.

## Review and merge gates

As checked November 28, main requires current `validate`, one approving review with code-owner
review enabled, and resolved conversations; admin enforcement is enabled. The base branch's
CODEOWNERS was a commented placeholder. The foundation names the three verified collaborators
with write access so future PRs have actual owners. The user authorized reviewed merges, not
fabricated approval or bypassing protection. Draft/stacked PRs should identify their base and the
prerequisite merge order. Root coordination owns final integration and exact validation evidence.

The next implementation tracks are assigned in [#143 (Jiany: actual ChatGPT integration)](https://github.com/Jiany-S/RAi/issues/143),
[#144 (Amir: inspectable evidence)](https://github.com/Jiany-S/RAi/issues/144), and
[#145 (Jad: frozen comparison/results)](https://github.com/Jiany-S/RAi/issues/145).
Keep the broad older PRs open for targeted reuse; this disposition does not silently close or
approve deferred work.

## November 28 implementation and review update

| PR       | Current disposition                                                                                                                                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #142     | Compatible bibliography appends fixed at `49d849d`; exact-head Linux CI passes. Approving collaborator review remains required.                                                                                                          |
| #151     | Planning content is included in #158; retain the history and use the implementation contracts.                                                                                                                                           |
| #152–155 | Keep the explicit evidence-stack order. Latest heads preserve the first judgment and distinguish unavailable or unqueued context from unchecked citations; 63 focused tests pass. Shared MCP/UI/full-text/venue work remains under #144. |
| #156     | Hold for the cost-reservation and nonadvancing-view fixes recorded in [#159](https://github.com/Jiany-S/RAi/issues/159), plus the foundation conflict and new exact-head checks.                                                         |
| #157     | Targeted fix stacked on #140: reject conflicting work identifiers before awarding recovery. Linux full verification and exact-head CI pass; preserve arXiv work-level version normalization.                                             |
| #158     | Owned project/PDF/source intake and bounded text retrieval. Actual ChatGPT file/OAuth acceptance and owned review-run binding remain gates.                                                                                              |

These are engineering review results. Green checks, internal AI review and synthetic probes do not
constitute code-owner approval, a live researcher pilot, or superior citation-review performance.
