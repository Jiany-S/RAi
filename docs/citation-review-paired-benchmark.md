# #145 paired citation-review benchmark

This is the retained eight-tool API/offline proposal and rehearsal contract. The current
[delivery plan](delivery-plan.md) and #145 govern new execution. The local thirteen-tool source
profile and hosted owned review need an explicit versioned adapter before this runner can measure
them. Proposed provider routes and old case choices below are not new paid-run authorization.

## Scope and comparison

Compare two conditions on the same API model. Generic receives competent instructions to check attribution, seek evidence, retain uncertainty, and offer corrections. RAi receives the versioned RAi workflow and evidence rubric. Both receive the same draft, sources, tools, template, limits, provider route, and settings. Record the exact instructions for each condition. Create fresh sessions with no state carried between arms.

Jad owns the API benchmark and scoring. Jiany owns the separate authenticated ChatGPT pilot, which covers manuscript import, paragraph review, evidence and access limits, correction previews, researcher decisions, and rescan. Amir owns retrieval, source identity and versions, access, and formatting. Jiany's six-approach study with supplied passages and tool outputs is a separate study. Its early generic 10/12 and RAi 7/12 passage result warrants investigation before any superiority claim.

## Offline rehearsal

Run `pnpm eval:review:offline-pair` from the repository root with Node 24 and pnpm 10.32.1. It uses a synthetic development manuscript, a frozen source fixture, and an injected transport through the API runner. It writes both arms and a paired score beneath `results/` using an isolated ledger. The printed score path is the entry point for review. The fixture supplies scripted actions to both arms, so its scores measure the pipeline.

The synthetic scorer checks that both arms attest to the same observed tool catalog, controller action schema, and runtime provenance. The effective instruction hashes are pinned separately. These observed pins remain provisional until the pair is rerun and frozen on a clean, reviewed integration commit.

Before the first real development run, review the exact Generic prompt against the baseline criteria above and record the content and hash of each arm's effective instructions.

## Proposed split and labels

Reuse the existing 60-paper [reference-check metadata catalog](../evals/benchmarks/reference-check/corpus.json) and its family memberships. Its current SHA-256 is 1b99241a806598359238cdb43cb493189f71bd6d3d67f8090bf6f443089a4dc3. Verify actual access/license and task eligibility for selected source versions before use. Keep all versions, formats and mutations of a family in its assigned split. Record exclusions and reasons before freezing.

| Split           | Families | Permitted use                                                                                                                                                                          |
| --------------- | -------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Development     |       10 | Test the workflow and refine prompts, labels, and thresholds. Start with one paper.                                                                                                    |
| Validation      |       10 | Check candidate settings and the scoring protocol before freeze.                                                                                                                       |
| Test (held-out) |       40 | Reserve for the frozen evaluation. Keep labels and results out of development. The 40 families describe the available pool. Declare the measured subset and selection rule in advance. |

The proposed first live case is arXiv 2608.19857v2, already assigned to development. The candidate uses ten TeX/BibTeX files and an abstract-only source snapshot with SHA-256 7e06ca5e89b9e08fd63f0da35072ee00e9198d31a4749d50cb2cfc59da16c294. Pin each manuscript file and its Fairmeta formatting profile and assets in the case inputs.

Use the [annotation sheet](citation-review-annotation-sheet.md) and [annotation rules](citation-review-annotation.md). Include naturally missing citations, independently reviewed removals, wrong identities or versions, unsupported or inflated claims, and controls. Use independently annotated case spans and blind the arms during adjudication where feasible. Predeclare disputed-item handling and track disputes separately. Store authorized evaluation inputs outside shared agent access and expose each model only to its designated review snapshot and tools. Keep gold, original versions of mutations, and adjudication artifacts outside reviewer access.

## Metrics

| Outcome               | Report and denominator                                                                                                                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Detection             | Precision over emitted findings and recall over eligible annotated issues. Break out gaps, wrong citations, and unsupported or inflated claims by family and type. Preserve the original-citation recovery and acceptable-alternative counts. |
| False alarms          | Flagged controls over annotated controls, separating new findings from incorrect verification verdicts.                                                                                                                                       |
| Supported suggestions | Suggestions with the correct source identity/version, sufficient inspected support, and suitable attribution over emitted suggestions. Report out-of-scope, insufficient, unavailable, and contradictory evidence separately where captured.  |
| Formatting            | Correct style, placement, and bibliography action over applicable correction previews. Keep each component visible.                                                                                                                           |
| Coverage              | Assessed paragraphs over issued paragraphs, per arm and per case. List partial/stopped runs and all planned attempts, including those with no usable output.                                                                                  |
| Unresolved            | Count abstentions, inaccessible sources, unchecked items, and unresolved findings with matching denominators. Report joint citation-set judgments separately from per-source judgments if adjudicated and captured.                           |
| Operations            | Report requests, latency, tool failures, tokens, settled estimate, retained reservations, and unknown cost separately.                                                                                                                        |
| Researcher outcomes   | Measure timed review and accepted, edited, or rejected suggestions in the authenticated ChatGPT pilot when a researcher participates.                                                                                                         |

The existing scorer reports gap precision and recall, control false alarms, supported-preview precision, coverage, failures, and usage. It also supports detection and agreement for annotated cited claims when the run supplies verification observations. The current runner's evidence tools cover issued gap findings, so existing-citation examples remain unassessed for automated citation verification. The annotation sheet retains separate criteria for formatting, source access, and joint support. Score those separately through a predeclared evaluator review where the automatic scorer lacks a dedicated metric. Treat an empty denominator as unavailable. Report paired results by family with sample size and uncertainty where sample size permits. Report a tiny smoke as an integration check.

## Source and tool agreement before freeze

**Amir's confirmed development smoke contract.** Both arms use the same hash-verified, abstract-only frozen snapshot for `2608.19857v2`, the runner's deterministic `citation-review-sources@1` evidence port, and `snapshot-bm25@1` with the recorded search constants. Use `fairmeta-plainnat-2608.19857v2-1` with the exact class and style digests in #165. The rehearsal exposes the eight `rai-citation-review` MCP tools from server `0.1.0` at the pinned commit and the controller's `rai_view_page`, with the action envelope derived from the controller schema. External provider processing still requires explicit input permission. [Amir's #145 handoff](https://github.com/Jiany-S/RAi/issues/145#issuecomment-7247134275)

Use the publisher DOI for the verified publication record and the exact versioned arXiv ID for a version-sensitive preprint. Retain the snapshot SHA-256, evidence ID, canonical work and version, `Abstract` locator, each quote's UTF-16 half-open offsets within `inspectedText`, and the inspected text SHA-256. Record identity, inspected scope, and support independently. Keep conflicting identities unassessed with the conflict limitation. Record unavailable text as scope `none` and support `not-assessed` with the access reason, including absence from the snapshot. Use `not-enough-evidence` when inspected text leaves a claim unresolved and `unsupported` with the contradictory quote when it contradicts the claim.

Binding the cited-claim queue and passage receipts from #152–#155 and automating joint citation-set verdicts are outside this patch. When joint support is annotated, keep one evaluator-only row per exact claim and citation set, with the group identifier, member keys and receipts, joint verdict, locator or limitation, and an independently declared set denominator. Joint verdicts require their own adjudication.

**Jiany.** Does the API scope isolate the workflow instructions while giving both arms the same manuscript, tools, and evidence? Please confirm whether the selected TeX/BibTeX and source excerpts may be processed on the proposed provider under the project’s access rules. Which host-only steps and decision records should the authenticated pilot own? Does the Generic prompt below define a fair baseline?

**Jad.** Record the answers and pin the repository commit, lockfile, runtime, separate instruction hashes, model route, case file hashes, tool schema and catalog hashes, source policy, budgets, scoring version, family assignments, and evaluator-only label hashes. The first real-paper labels still need independent annotation. Keep the protocol provisional until review.

### Generic baseline proposed for review

The controller's shared tool instructions and action schema apply to both arms. The Generic arm adds the plain review brief below as `generic@2`. The RAi arm adds the packaged workflow and evidence rubric. The scorer records each arm's full effective system-instruction hash.

> Review the manuscript paragraph by paragraph for claims that need citations and for existing citations that point to the wrong work or do not support the claim as written. Read enough surrounding text to recognize nearby attribution, common knowledge in the field, and the authors’ own results. Avoid flagging these without a specific reason. Use the available tools to find candidate sources and check the cited work, its version, and the material you can inspect. Distinguish contradictory evidence from insufficient or unavailable evidence. Leave uncertain cases unresolved and explain why. For supported corrections, identify the claim and propose a specific citation, replacement, or wording change. Use the available citation preview when applicable. Record the paragraphs you assessed and summarize any remaining issues or unreviewed portions.

## Integration dependencies

This local candidate reconciles #166's admission and paging fixes and #169's paired admission with #171's offline-pair provenance, including the pinned Fairmeta profile from #165. The exact integration commit still needs approval and verification. Rerun the paired checks on that clean commit before freezing the pins.

## Bounded live proposal

Paid inference is paused. Finish the offline paired smoke, freeze checks, and development labels first. The proposed route for a future one-paper, two-arm development smoke is Amazon Bedrock Runtime InvokeModel, Standard US geographic profile for Sonnet 4.6 from us-east-1. A synthetic structured-output probe reached that route. The optional Runtime transport previously reviewed locally at 190d9be1c6b19e69cad90beedbb0430c83df3e04 needs to be reviewed with the exact future run commit.

Recorded US geographic Standard uncached rates are USD 3.30 input and USD 16.50 output per million tokens. The reviewed candidate reserves USD 0.693792 per dispatch at the defensive cache-write ceiling. Propose USD 2 per arm and USD 4 for the pair. Each arm uses at most 150 model steps, 300 tool calls, 20 minutes, and 2,048 output tokens per call. The ledger may stop a run before full coverage. Recheck the route and rates before any invocation. [Amazon Bedrock pricing](https://aws.amazon.com/bedrock/pricing/)

Before dispatch, confirm review of the exact commit and manifests, authorized manuscript access and source scope, the account's effective retention and invocation logging, and reconciled prior charges including unknown usage. Use the persistent shared ledger and keep total project spend below USD 100. After the first arm, require settled spend and inspect the observed status and coverage before launching the second. Preserve failures and stop on unknown charges, route drift, or policy mismatch. Request separate authorization before resuming paid work or expanding beyond the first development pair.
