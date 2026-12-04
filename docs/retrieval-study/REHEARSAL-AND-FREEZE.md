# Offline rehearsal and freeze

**Synthetic rehearsal. Proposed rules, unagreed.** The rehearsal exercises the workflow with scripted responses. It supplies no evidence about measured review quality or delivery in the research interface.

## Rehearse and verify

Run from the repository root using a fresh output ID and existing dependencies.

```powershell
node --import tsx evals/retrieval-study/rehearse.ts rehearsal-01
node --import tsx evals/retrieval-study/freeze.ts verify-rehearsal rehearsal-01
```

The first command writes and verifies a rehearsal freeze under `results/retrieval-study/rehearsals/rehearsal-01/`. It uses three synthetic multi-file families and nine planned slots in development A/B/C, validation one B/C/A, and validation two C/A/B order. A uses saved files. Every B/C run uses the interactive feeder and actual relay, requests one batch under the twenty-paragraph and 40,000-byte limits, and preserves the first bytes. Scenarios include valid, invalid, missing, partial, stopped, and differing first and accepted finals. Use `observations/three-arm/observations.json`, `scores.json` and `tables.md` for diagnostic results. Session identifiers and timestamps may vary between rehearsals.

## Rebuild paper-01 candidate pins

Use only the paper-01 reviewer directory with `draft.json`, `paragraph-inventory.json` and `source-snapshot.json`. Run from the final clean commit with a fresh ID.

```powershell
node --import tsx evals/retrieval-study/prepare-development.ts PAPER_01_REVIEWER_DIRECTORY paper-01-candidate
```

The candidate saves the three Arm A attachments, exact reviewer and attachment hashes, all three assembled instruction files, protocol quote and amendments pins, selection metadata hash, implementation pins and both local reference frames under ignored results. Its summary prints attachment counts and sizes and effective tool hashes. Keep the frames and reviewer artifacts local. It creates no approval or measured freeze. Supply real evidence and packet bindings in the separate measured recipe.

## Freeze inputs

The rehearsal creates a relative-path `freeze-recipe.json` and an exact-byte sealed `freeze/freeze.json`. The three delivered instruction assemblies normalize CRLF or CR to LF and append the next file after two LF separators, retaining all source bytes after canonicalization. A includes the common and ordinary-review instructions. B includes common and the generic tool instructions. C adds its instructions and four packaged policy files to B's text. Bootstrap frames are distinct run artifacts with their own hashes. The protocol, amendments and instruction assembly reference are pinned separately from the delivered instructions. The protocol's canonical LF hash must match the amendment quote.

The verifier reconstructs exact pins for the target plan, neutral cited-pair inventory and operator observation plan. The inventory must agree with the cited-pair lists in the operator plan. Conversion and scoring independently verify the freeze and stamp its digest on their outputs. Frozen scoring also reconverts retained captures in memory and rejects an observations file that differs, including edited counts or missing checks. The verifier also reconstructs pins for the settings, routes, scoring disposition, arm order and all in-scope IDs, current commit and runtime, code, rules, per-family draft/inventory/snapshot, and every selected reply and tool frame. Code and instructions are LF-canonicalized. Packet files, route and agreement receipts, bootstrap frames, and replies are hashed exactly. The catalog and action hashes use the relay's compact JSON representation. The seal detects accidental changes to the manifest itself. Retain the manifest and expected digest together for review.

For a separate freeze, pass a repository-relative recipe path. Use a new freeze ID.

```powershell
node --import tsx evals/retrieval-study/freeze.ts build freeze-01 results/retrieval-study/freeze-recipe.json
node --import tsx evals/retrieval-study/freeze.ts verify freeze-01
```

The December 3 measured recipe requires `scope: "development-only"`, one family (`paper-01`), three attempt IDs in A/B/C order and two reference bootstraps for B/C. The nine slots stay visible in the plan. Validation is **NOT RUN**. The freeze records the 13:00 UTC gate deadline and all hard budgets. Confirm the revised cutoff with the team before sealing a measured freeze. The paragraph-batch ceiling is 20 whole paragraphs and 40,000 UTF-8 bytes. The verifier checks these caps against both bootstrap frames.

A measured freeze requires a clean tree, confirmed visible settings, capture and delivery routes with evidence, `routes.uploadAuthorization`, and an agreed scoring receipt. It pins the exact bytes of those records. It checks paper-01 reviewer packets and the evaluator artifact pins from the target-status receipt. Only the authorized local operator runs these packet checks. The receipt's `selectionSha256` must equal the selection pin under the freeze's UTF-8 LF hash policy.

The current measured converter requires a pinned Arm A timing receipt bound to a
dual-copy capture record. Measured freezes therefore accept only
`whole-message-code-copy-exact`, with its separate strict capture approval.
`native-exact`, `clipboard-exact` and `clipboard-crlf-approved` remain available
for rehearsal and diagnostics; a measured recipe using one fails before sealing
with `MEASURED_CAPTURE_ROUTE_UNSUPPORTED`. Agree and implement their timing
contract before enabling them for a measured run. This guard does not approve the
dual-copy route or clear any other measured gate.

Set `toolApproval` to `{catalog, actionSchema, record}`. The record has kind `citation-review-tool-approval@1`, the same two hashes, and `approved: true`. Paper-01 candidate output records the two effective hashes for reapproval. Keep the original candidates as comparison values. Build the pre-run seal with approved reference frames. In the conversion recipe bind the actual B/C frames and selected on-time captures, and retain the pre-run seal alongside it.

Set `scoringInputs.adjudication` to the local receipt covering each applicable paper-01 target and control. The builder checks coverage, distinct annotators and the exact target-plan hash. It pins the receipt by byte count and SHA-256. Keep annotator identities, inspected scope, retained disputes and adjudicated rulings local. [Blank record templates](run-pack/RECORD-TEMPLATES.md)

The builder checks recorded evidence and bindings. Visible UI settings, actual delivery, authorization and scoring agreement still require human confirmation. A local rehearsal and candidate pins do not clear the measured freeze.

## Packet verification

```powershell
node --import tsx evals/retrieval-study/check-packets.ts
```

The checker uses the canonical target-status manifest by default and prints one path and PASS or FAIL per file. For a staging root, pass that repository-relative directory as the first argument and mirror the manifest paths beneath it. The checker uses exact byte counts and SHA-256, streams evaluator bytes only into their hash, and fails for missing files. Synthetic tests use explicitly supplied manifest fixtures.

## Runtime comparison

This rehearsal used Node `v24.22.2`, Python `3.14.3` and pypdf `6.15.0`. The selection manifest records `v24.21.0`, `3.13.5` and `6.1.3`. Node executes the relay, parser, capture and scoring code during a measured run, so pin the measured runtime even when its catalog and action hashes agree. Python and pypdf can affect packet extraction and preparation when inputs are regenerated. They do not extract or rewrite bytes during review of already frozen packets. The freeze records their versions without re-extracting any document.

## Proposed dual-copy freeze gate

**Proposed and unagreed.** A measured recipe using `routes.capture: "whole-message-code-copy-exact"` must name a repository-relative `routes.captureApproval` JSON file. It must have the exact route, `approved: true`, and a `record` decision identifier. Supply capture preflight evidence in `routes.captureEvidence` and delivery evidence in `routes.deliveryEvidence`. The builder and verifier validate the route approval and hash its exact bytes. The same approval file is required by the dual-copy command. Keep the first-copy artifacts and the route outcome receipt for each response, and include retained receipt and reply paths in the conversion freeze's `replies` inventory.

**Keep strict framing.** Omit `allowIdenticalBareJson` or set it to false. The freeze pins the exact approval bytes and rejects a measured freeze if the approval enables bare JSON. The opt-in remains available for diagnostics only. [Confirmed evidence and strict outcomes](DUAL-COPY-CAPTURE-PROTOTYPE.md#confirmed-whole-message-copy-evidence).

The team still needs to agree on the route, comparison and failure rules, exact save actions, and evidence required to clear preflight. The normal synthetic rehearsal uses its existing synthetic capture path. Focused local tests use synthetic inputs to exercise the proposed route and approval gate. Measured acceptance depends on the actual-session checks in the [capture proposal](DUAL-COPY-CAPTURE-PROTOTYPE.md).

## Proposed Arm A prompt and offset change

**Team agreement is required before any study run.** The opening sentence in the
combined draft matches the new sentence in the Arm A instructions. Report the
virtual path from the `FILE` header and count offsets from that file's content
in UTF-16 code units. The bytes field in the header still frames each section in
UTF-8 bytes.

Regenerate Arm A bundles and rebuild the freeze after agreement. The following
pins change for this proposal.

| Freeze entry                                          | Effect                                                                                               |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `instructions` → A → `sources` → `raw-generic.md`     | Canonical LF byte count and SHA-256                                                                  |
| `instructions` → A and delivered `instructions-A.txt` | Assembled byte count and SHA-256                                                                     |
| `armAAttachments[].files` → `combined-draft.txt`      | Exact byte count and SHA-256 for each family                                                         |
| `armAAttachments[].manifest`                          | Exact byte count and SHA-256 for each family's `manifest.json`, which records the new attachment pin |
| `implementation`                                      | Canonical LF pins for `arm-a-attachments.ts`, `RUNBOOK.md`, and this freeze guide                    |
| `freeze.sha256`                                       | Exact manifest seal. Freeze-bound observations and scores carry the new `freezeSha256`.              |

When moving a regenerated bundle, update its recipe manifest path and the
corresponding recorded attachment paths. The revised A sheets carry the
approval gate. The A prompt source and assembly are pinned independently from
the B/C instruction assemblies, protocol text, tool catalog and action schema.

## Recommended common reply format

**Recommended for team agreement.** The shared instructions require one `json`-labeled fenced block per response in every arm. The response-format paragraph in `evals/prompts/citation-review-retrieval-v1/common.md` specifies:

> Return exactly one fenced json block containing one JSON object per response, with no prose outside the block.

This wording preserves the one-block requirement and specifies the code-block label. Keep the existing route identifier and strict framing. The confirmed whole-message evidence includes two fenced replies that pass strict comparison and one multiline plain-text reply that fails it.

Rebuild the affected pins after agreement.

| Freeze entry                                                                       | What to rebuild                                                                                                                                        |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `instructions` → A, B, C → `sources` → `common.md`                                 | Rebuild the canonical LF byte count and SHA-256 in each arm.                                                                                           |
| `instructions` → A, B, C                                                           | Regenerate `instructions-A.txt`, `instructions-B.txt`, and `instructions-C.txt` and pin each assembly’s LF byte count and SHA-256.                     |
| `protocols.protocol`, `protocols.quotedProtocolSha256`, and `protocols.amendments` | If a later decision changes the extraction rule, rebuild both protocol documents and the amendment’s canonical SHA-256 quote.                          |
| `recipe.routes.capture` and capture approval and preflight evidence                | Pin the agreed route ID, exact approval bytes and hash, and verified preflight evidence. Keep the existing route identifier and effective setting off. |
| `implementation`                                                                   | Rebuild canonical LF pins for the runbook, capture proposal, this guide, and any capture code or configuration changed at adoption.                    |
| `freeze.sha256`                                                                    | Rebuild the manifest seal. Freeze-bound observations, scores, and tables refer to the new digest.                                                      |

The common prompt update changed the shared source and all three instruction assembly hashes. The development update changes the A-only literal citation rules and B/C pacing and batch instructions. The relay's new catalog cap requires tool reapproval. The action schema retains its request-envelope structure.
