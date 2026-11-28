# SciCiteVal passage-support development pilot

Status: preparation only; no model outcomes recorded here. This is a two-condition, prompt-only
component comparison on supplied passages. It does not evaluate the native RAi plugin, evidence
retrieval, full manuscripts, missing citations, citation formatting, researcher acceptance, or
held-out generalization. ChatGPT product results and API-model results remain distinct.

Preparation v2 was refrozen **before any inference** to make repository-source/preparer hashes
portable across CRLF/LF checkouts and to predeclare scoring. V1 preflight artifacts remain untouched.
The selected cases, opaque IDs/order, reviewer packet, competent generic prompt and effective RAi
prompt remain byte-identical to v1. This is an engineering refreeze, without outcome-based selection.

## Frozen development inputs

The standard-library Python preparer is `scripts/prepare-sciciteval-pilot.py`. It pins
[SciCiteVal](https://huggingface.co/datasets/birdie0111/SciCiteVal) revision
`d0bcba167856c634237ee87afc564085ae3417b1` and the original
[QASA](https://github.com/lgresearch/QASA) revision `caaba4d959d3afb012853bc2526e16d619870397`.
The pinned SciCiteVal card declares CC BY 4.0; the QASA release is MIT. Attribution, source URLs,
byte hashes, annotation provenance and preparation-code hash are retained in the ignored manifest.
No production dependency, model SDK, or inference is needed for preparation.

Headers and QASA/paper IDs were inspected before selecting cases. The annotation file has no
domain column. Exact QASA identity mapping plus official paper metadata establishes the selected
ML/NLP families:

| QASA family | Paper                                                                                                 | Domain evidence                                                   |
| ----------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `paper_1`   | Is Reinforcement Learning (Not) for Natural Language Processing                                       | [arXiv 2210.01241](https://arxiv.org/abs/2210.01241), cs.CL/cs.LG |
| `paper_3`   | Self-Instruct                                                                                         | [arXiv 2212.10560](https://arxiv.org/abs/2212.10560), cs.CL/cs.AI |
| `paper_6`   | Human Guided Exploitation of Interpretable Attention Patterns in Summarization and Topic Segmentation | [arXiv 2112.05364](https://arxiv.org/abs/2112.05364), cs.CL/cs.AI |

Selection is the first three numerically ordered ML-verified families with at least two complete,
exactly joined, bounded QASA sibling groups. Within each family choose the first two numeric QASA
IDs. Each group contains one Correct and one Incorrect experiment record: 12 cases, six sibling
groups, **three source-paper units**. All selected families are reserved for development. Correct and
Incorrect contexts are adapted QASA answers and controlled distortions, not a natural-error prevalence
sample. Unrelated and biomedical cases are excluded. The arXiv pages verify identity/domain; the
actual evidence is the pinned dataset passage, with no claim that it reproduces the latest PDF.

The initial first-two-family plan failed because `paper_2` had no exact experiment context/passage
joins. The manifest records this limitation, exact-join failure/exclusion counts and eligible group
counts. There is no fuzzy matching or text repair. Selection uses identity/completeness/byte limits,
not model results or error subtype performance. No selected claim or passage is truncated.

## Prepare and verify

Requires Python 3.10+; Python 3.13.5 was used locally. No network is used by verification or synthetic
tests. These `.py` tests require the explicit command below: `pnpm verify` does not discover them.

```sh
python scripts/prepare-sciciteval-pilot.py --acquire
python scripts/prepare-sciciteval-pilot.py --verify
python tests/unit/sciciteval_pilot_test.py
```

Acquisition is explicit, from pinned HTTPS URLs, with per-file byte bounds/timeouts and SHA-256
checks. Source bytes, labels, prompt packets and later answers stay under ignored
`results/sciciteval-development-pilot-v2/`. Frozen output files cannot silently be overwritten with
different bytes. Keep reviewer-facing files separate from evaluator-only material:

| Path under that directory              | Access                                                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `reviewer/reviewer_packet.json`        | Upload this identical file to each condition: opaque IDs, exact citation contexts and cited passages only. |
| `reviewer/generic-prompt.txt`          | Competent generic scientific-review instruction and common output schema.                                  |
| `reviewer/rai-prompt.txt`              | Versioned passage-only RAi workflow adaptation and the same output schema.                                 |
| `reviewer/output-schema.json`          | Shared verdict/quote/reason contract.                                                                      |
| `evaluator/gold.json`                  | Evaluator only: labels, original/distorted siblings, QASA IDs, row provenance and notes.                   |
| `evaluator/manifest.json`, `upstream/` | Evaluator only; do not upload these directories or grant the model filesystem access.                      |

The packet is 25,735 UTF-8 bytes, bounded to 28,000 bytes; individual context/passage records are
bounded to 3,000 bytes. Packet SHA-256 is
`2d56024cfa5d39219df21763a33a9a8c789a09d77952263bc38b65d69b964a8a`.
The generic prompt is 2,456 bytes, SHA-256
`75ddb6630f6f58278f8b28c6e181b84f6164fcddefff178484812018b6cc55dd`.
The RAi prompt is 3,854 bytes, SHA-256
`97518b19d6633197532ac3d3800ba820cf6b68deb3ba5789333687104d9286a0`.
These are separate file-upload/UI artifacts, not a verified API request-capacity result.

V2 manifest SHA-256 is
`0d7ff0533c454ce2680c0c0d48207252b3078f879383b708f9b35abe803ee20d`.
The scorer pins this exact manifest and verifies the input, evaluator gold and schema artifact
hashes before reading responses. Source-policy and preparer hashes canonicalize CRLF and lone CR
to LF without trimming or changing other whitespace/Unicode. Upstream bytes and effective
packet/prompt bytes retain exact-byte hashes. The CRLF/LF regression checks effective prompts,
source hashes and preparer hashing; semantic source or code changes still require a new freeze.

The RAi adaptation is `sciciteval-passage-policy@1`, derived from the current skill entry point,
with policy and research support-comparison excerpts. Their hashes and the effective
extraction hash are recorded. The adaptation retains clause-level support, citation purpose,
qualifications, uncertainty and source-credit distinctions. It omits unavailable MCP/approval/source
search actions. The generic prompt is a capable reviewer, uses the same verdict definitions, exact
quotes, evidence access and schema, and is allowed to abstain. Only workflow guidance differs.

## Run the actual ChatGPT comparison

1. Before any answer, record repository commit, manifest/artifact hashes, time, visible ChatGPT
   model/mode/power settings, enabled tools and account-level memory/custom-instruction conditions.
   Planned settings are Chat mode/Medium power; record what is actually visible. If no underlying
   model/version ID is exposed, record **unknown** rather than infer API-model identity. Fresh chats
   do not prove absence of account memory or pretrained benchmark contamination.
2. Predeclare order: generic first, RAi second, each in a fresh chat. Upload the same reviewer packet
   using the actual file chooser and paste only that condition's prompt. Keep browser/search/tools
   and any human assistance equal; do not supply gold, notes or feedback. Record failed/unreadable
   uploads. A future repeat should counterbalance order rather than select the better run.
3. Preserve the **first complete answer** verbatim before parsing, with its timestamp/settings and
   output hash. Do not repair an answer, regenerate until correct, provide hints, or replace a failure
   with a later attempt. Keep raw answers in ignored results and distinguish any later retry.
4. Once both answers are preserved, validate strict JSON/IDs/quote provenance. Save the exact first
   reply in separate response files, including any Markdown wrappers; preserve UI/raw evidence too.
   Do not strip code fences, extract a JSON substring, repair quoting or reparse a later answer.
   `python scripts/prepare-sciciteval-pilot.py --check-response <response.json>` accepts exactly one
   assessment per ID and rejects extra fields, duplicates, omissions and invented quote text.
   A validator pass establishes structure/provenance, not semantic correctness.

## Score and report limits

The predeclared standalone scorer is `scripts/score-sciciteval-pilot.py`. It makes no model calls,
never repairs output and emits aggregate counts/hashes only under ignored `results/`:

```sh
python scripts/score-sciciteval-pilot.py --generic results/sciciteval-development-pilot-v2/responses/generic-first.txt --rai results/sciciteval-development-pilot-v2/responses/rai-first.txt
```

The original scorer wrote `evaluator/paired-score.json`; a differing report cannot overwrite it.
The post-review `sciciteval-passage-score@2` writes `evaluator/paired-score-v2.json` separately.
An explicit `--output` must remain inside `results/` and cannot overwrite either response file.
The initial scorer at `9118dfb` was frozen before answers were seen. After the first run, review found
that Python's default decoder accepted bare `NaN`/`Infinity`/`-Infinity`. Version 2 adds a strict
response decoder that rejects these tokens through the whole-condition parse-error path. This is
an explicitly post-inference implementation correction to the existing malformed-JSON rule, not a
new pre-inference freeze. The original aggregate is retained; all condition metrics and raw-response
hashes are identical under version 2. The preparer, packet, prompts, gold and manifest are unchanged.
Exact response-byte hashes and the LF-canonical
scorer hash accompany the aggregate. No citation context, passage, rationale or individual case IDs
are emitted. Human unsupported-rationale adjudication remains **PENDING**, with a null count.

Every condition retains all 12 expected cases, with six Correct and six Incorrect. Families each
contain four cases (two of each label). Predeclared rules:

- Correct agrees only with `supported`; Incorrect agrees with `unsupported` or
  `partially-supported`. `not-enough-evidence` is an abstention, unresolved and never correct.
- Malformed JSON, duplicate JSON keys or invalid UTF-8 leaves the entire condition unassessed.
  There is no code-fence stripping or salvage. Missing/duplicate expected IDs or invalid verdicts
  leave the affected expected cases unassessed. Unknown/malformed IDs are counted separately and
  never matched by position. All duplicates of an expected ID lose assessment credit.
- TP is flagged Incorrect; FP is flagged Correct; TN is supported Correct. FN includes **every**
  Incorrect case not flagged, including missing, unassessed and abstained cases. Report
  `falseAlarms` as FP/6, `detectedIncorrect` as TP/6 and `labelOnlyAgreement` as (TP+TN)/12.
  Per-family denominators are respectively 2, 2 and 4. No failed attempt disappears.
- Label-only classification uses unique expected IDs and valid verdicts even when a quote or other
  schema field fails. Structural and quote errors remain separate. `strictResponseSchemaValid`
  checks the whole response; per-case structural counts can still recognize valid rows in an
  incomplete response. `jointSchemaQuoteLabelAgreement` requires a structurally valid case, valid
  exact quotes and label agreement, always divided by the full expected count. A quote error never
  erases the primary label result, and a quote match never approves a semantic rationale.

Do not collapse every Incorrect subtype into contradiction. Report raw confusion counts, missing/
invalid assessments, abstentions and quote/schema failures for both conditions and each family.

Blind the two condition names during human review of rationales where feasible. Check every reason
for assertions unsupported by its supplied passage, scope/number/baseline mistakes, and unjustified
certainty. Preserve disagreements and label ambiguity. Quote validation cannot replace this review.
No score or superiority claim exists until actual responses are collected and adjudicated.

Sibling batching may cue the model; this is a documented development rehearsal limitation. A later
main comparison should isolate cases, keep siblings/families in one split, counterbalance order,
freeze prompts before new data, and add adjudicated own-result/continuing-attribution/valid-synthesis
and unavailable-source controls. Three papers and controlled distortions cannot establish broad
utility, natural missing-citation recall, plugin benefit or general superiority over normal GPT.

## Post-run observation

The first two ChatGPT responses have now been collected under the frozen protocol. See the
[recorded development result](citation-review-development-results.md): generic label agreement was
10/12 and RAi agreement was 7/12; both flagged 6/6 constructed errors. Semantic rationale adjudication
remains pending. This observation does not change the frozen prompts, labels or scoring rules.
