# Citation-review foundation: evidence and team handoff

This records component evidence at its named historical commits. The consolidated release is
#174 and must pass its own exact-head checks; [the delivery plan](delivery-plan.md) defines
current ownership and unfinished actual-host/evaluation acceptance. Historical pass counts are
not a total for the new release or evidence of model superiority.

As of November 28, 2026, RAi has a runnable **local citation-review foundation** in
[#142](https://github.com/Jiany-S/RAi/pull/142), on `codex/plugin-foundation`.
It has not been deployed as an authenticated ChatGPT service, and no improvement over a baseline
LLM has been measured. Presentation is December 5.

## What works

The host supplies semantic judgments through eight MCP tools. RAi tracks explicit paragraph
coverage, prepares bounded source evidence, validates quoted spans, previews citation additions,
and separates model proposals from operator decisions. The loopback panel supports selected
LaTeX/BibTeX input, inspection, accept/reject, export, and applying accepted proposals as a new
revision followed by another scan. Changed drafts invalidate old evidence and decisions.

The packaged skill supplies the review policy. The optional public-index adapter uses existing
Crossref/arXiv resolvers without backend inference. A separate API controller, OpenRouter adapter,
and persistent local spend ledger support deliberate experiments; they are not silently invoked
by the host tools. See [setup and contracts](citation-review-plugin.md).

## Reproducible checks

Environment: Windows, Node **24.21.0**, pnpm **10.32.1**, frozen lockfile, Docker Desktop with Linux
containers (Docker server 28.4.0). Default system Node/pnpm were not used. The full local verification
below ran at `430a43665e55f575e9a81bf303a3862f5147994c`.

| Check                                                 | Observed result                                                                                                                             | What it establishes                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `pnpm verify`                                         | Exit 0: typecheck, lint, format, **1,422 tests in 97 files**, **58 PostgreSQL integration tests in 5 files**, legacy synthetic smoke, build | Repository engineering checks; not research quality                                              |
| `pnpm eval:review:smoke`                              | All ten gates true; 3 scripted completions, 0 network requests, USD 0                                                                       | Legacy injected-model workflow plumbing with explicit synthetic provenance                       |
| `pnpm demo:rehearsal`                                 | Exit 0, including ownership/replay/unavailable-provider failures                                                                            | Retained platform regression check; does not establish ownership for the new local session store |
| Compiled `dist/mcp/citation-review-main.js --fixture` | Official MCP client listed all 8 tools; embedded panel returned HTTP 200; clean client shutdown                                             | Compiled transport/assets run without copying a static directory                                 |
| Packaged skill validator                              | `Skill is valid!`                                                                                                                           | Skill structure, not semantic accuracy                                                           |
| Browser walkthrough                                   | Preview → accept → JSON download → apply as next draft → coverage reset → explicit rescan complete                                          | Actual synthetic local UI behavior; no real researcher feedback claimed                          |

The browser rescan returned one assessed paragraph, complete coverage, and zero unresolved findings
after an explicitly supplied empty-findings assessment of the edited synthetic draft. That is a
workflow assertion, not evidence that a real manuscript has no missing references.

The initial broad Windows test run had 1,410 passes and 10 CLI startup timeouts. Isolated checks
also exposed a genuine stdin-EOF shutdown defect and a positive control that did not require a
successful process exit. Credential guards now precede heavy composition imports; MCP closes on
pipe EOF; the control requires exit 0. New tests distinguish stdio shutdown from panel-only mode.
Windows runs test files serially to avoid child-process startup contention; Linux keeps its
existing worker limit. Exit, authorization, protocol-output, and timeout assertions were preserved.

The current-head Linux `validate` run and its exact commit are linked in #142. Earlier Linux CI at
`516b801c9d107298471d91a70ff8357a1e0d1d75` passed all required steps, including the new offline smoke
and Docker rehearsal; that older success alone does not validate later changes.

## API instruction and context readiness

The final API packing changes have 30 focused controller tests, including four new readiness
cases. They use the actual skill/policy/tool files, all eight real MCP schemas, an in-memory MCP
server, and the real OpenRouter adapter with a fake transport/ledger. No inference or billing occurs.

`evals/agents/citation-review-instruction.ts` composes those three instruction files by normalizing
line endings and Markdown table presentation. All substantive wording and code remain. The helper
returns separate raw-source hashes and a version/hash for the actual effective text. The measured
composition is 11,232 bytes, SHA-256
`fb08c9c6b3cba16a6b8d9425b5b422ee3ad4729bde7f65960ae8b4487d8781a0`.

A 1,000-byte synthetic abstract workflow completes all eight tools, export, and model finish.
Its largest controller request is **23,972 bytes**, and its largest encoded OpenRouter body is
**24,322 bytes**, within the unchanged 24,000/32,000-byte caps. Older history is evicted only when
needed. The latest result remains complete, and a bounded server-derived active claim preserves
the exact claim/span/revision alongside inspected text for the semantic assessment. Revision
changes clear that context. A dedicated eviction test verifies both texts are actually supplied;
an oversized latest result still stops explicitly with `context-limit`.

This fixture leaves only **28 bytes** at the controller cap. It does not establish whole-paper
capacity: larger metadata, multiple findings, and accumulated evidence can exceed it. Jad's #145
requires representative offline whole-paper checks and typed context views/pagination where
needed before scaling paid runs. Do not silently truncate evidence or treat partial runs as complete.
Follow-up: the #145 controller views and offline whole-paper measurements are recorded in
[citation-review-capacity.md](citation-review-capacity.md); the byte figures above describe the
#142 controller.

## Source-access observations

Two manual probes used self-authored CS examples and public identifiers, with no model calls:

- DOI `10.18653/v1/2021.naacl-main.359`: two public-index requests returned a consistent identity,
  but no inspected abstract/full text. The result retained scope `none` and support `not-assessed`.
- arXiv `1706.03762v7`: two public-index requests retained conflicting metadata, ambiguous identity,
  scope `none`, and support `not-assessed`. Rechecking after version-handling fixes retained the
  ambiguity. It needs record-level adjudication, not an unconditional relaxed match.

These are development availability observations, not a retrieval benchmark or support judgment.
Their temporary local scripts/artifacts are ignored, not distributed as an evaluation corpus.
The deterministic tests do exercise the real arXiv resolver shape (base ID plus separate version)
and pin known versions for newly added records. Existing unversioned bibliography entries can be
reused unchanged; that documented limitation is not version certification.

## Research and cost boundaries

The [research rationale](citation-review-research.md) links primary studies and defines the error
taxonomy. The [evaluation protocol](citation-review-evaluation.md) distinguishes controlled removal
recovery, natural gaps, support, credit, formatting, and researcher usefulness. Neither document
contains a held-out RAi result. The scripted tests and hand-authored skill exercises cannot be
reported as better performance than ChatGPT.

**Paid model calls during this foundation work: 0; model spending: USD 0.** Current supplied
OpenRouter allocation: **USD 11**. Total project spending must remain below USD 100 including
previous expenditure. Previous lifetime spending has not been reconciled here, so neither amount
is a claim about the remaining lifetime balance. The supplied key was not copied into source,
configuration, model context, or logs. Live OpenRouter response/billing compatibility still needs
the explicitly budgeted development smoke in #145.

## What the next three owners should do

| Owner             | Assigned issue                                    | Concrete next outcome                                                                                                                      |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Jiany (`Jiany-S`) | [#143](https://github.com/Jiany-S/RAi/issues/143) | Authenticated actual ChatGPT connection, authorized file input, owned persistence, and hosted review UI                                    |
| Amir (`AmzBG`)    | [#144](https://github.com/Jiany-S/RAi/issues/144) | Inspectable permitted source text, adjudicated identity/version behavior, bounded source-chain follow-up, one selected formatting template |
| Jad (`Jadjnm`)    | [#145](https://github.com/Jiany-S/RAi/issues/145) | Explicit API runner, frozen fair comparison, expert labels, measured costs/results and failure analysis                                    |

Read the assigned issue and `AGENTS.md` before starting. Agree on the selected papers, access,
template, and tool contracts before freezing an evaluation. Keep the competent same-model,
same-tools comparison separate from the actual ChatGPT pilot. The report, poster, operational
traces, failure demonstration, and course evidence remain part of delivery.

## Review and release gates

Prerequisites #117, #118, and #124 were updated, checked, approved, and merged through normal
protection. Main is incorporated through `e8b759fb7ade06942848a02051d199e6e1ec9625`. The foundation
reuses #139 at `71a33fb4e1e7af6f270389f16023ca7ec8a64a26` plus reviewed resolver follow-ups; other
open PRs are not blanket-approved. See [PR disposition](citation-review-pr-disposition.md).

Main requires current `validate`, one approving review with code-owner review enabled, and resolved
conversations; admin enforcement is enabled. The base CODEOWNERS file was a placeholder. This PR
names the three verified collaborators with write access. Jiany authored this PR and cannot approve it;
Amir or Jad must provide the required independent collaborator review. No protection was bypassed.

Remote HTTPS/authentication, actor isolation, durable owned sessions/deletion, ChatGPT-authorized
file ingestion, and the actual MCP Apps bridge are still release gates. Full-text access and
venue-specific formatting require their own acceptance. Do not expose the anonymous local panel
publicly or describe this foundation as an already deployed private-draft plugin.

To try the existing local workflow, use Node 24 and pnpm 10.32.1 on `codex/plugin-foundation`:

```sh
pnpm install --frozen-lockfile
pnpm demo:review
```

Open the loopback URL printed to stderr. The fixture is explicitly synthetic and costs nothing.
