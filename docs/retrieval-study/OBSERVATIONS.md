# Three-arm observation converter

**Proposed rules. Unagreed.** This tool produces observations and capture evidence. The choice of response for scoring remains undecided wherever there is a discrepancy or uncertainty. The converter performs no scoring.

Run from the worktree root with a trusted operator plan and a new output ID.

```powershell
node --import tsx evals/retrieval-study/convert.ts PATH_TO_OPERATOR_PLAN OBSERVATION_RUN_ID --freeze results/retrieval-study/freezes/FREEZE_ID
```

The converter creates `results/retrieval-study/observations/OBSERVATION_RUN_ID/`. It preserves the exact plan and available raw reply bytes in that directory and emits `observations.json`. Exclusive writes refuse an existing output ID. Conversion verifies the freeze, requires the original pinned operator plan, checks the nine ordered slots, and records the freeze digest. A missing capture stays in its planned slot. Reusing a reply file, relay run, or operator session across attempts is rejected, including resolved path aliases. Input pin mismatches fail conversion. For a failed conversion, keep the existing output directory and use a new ID for another invocation.

## Trusted operator plan

The UTF-8 JSON plan has `kind: "citation-review-observation-plan@1"`, a `drafts` array and an `attempts` array. Paths are absolute or relative to the plan file.

| Row         | Fields                                                                                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draft       | `id`, `draft: {path, bytes, sha256}`, `revision`, `snapshot: {path, bytes, sha256}`, optional `citedPairs`.                                                                                                             |
| A attempt   | `id`, `draftId`, `arm: "A"`, `reply`, optional `reason`. The reply path is the reserved capture slot, even when absent.                                                                                                 |
| B/C attempt | `id`, `draftId`, `arm: "B"` or `"C"`, `relayRun`, `operatorSession`, optional `reason`, `observedFinalTurns`, and `observedLockedCaptureFinal`. With the feeder, `relayRun` is the `relay/` child of `operatorSession`. |

The draft file uses the relay's actual `{sources, root?}` contract, with source text keyed by virtual LaTeX/BibTeX filenames. Byte count, SHA-256 and the repo's draft revision must match the plan. When present, the relay manifest must match the arm, revision and both input hashes. Model-reported paths, hashes and revisions have no authority over the input links.

Each optional frozen cited-pair row is `{id, file, key, start, end}`, with half-open UTF-16 claim offsets in the virtual file, within a parser-issued paragraph carrying that citation key. With an omitted inventory, the planned and reported cited-pair counts are null. A supplied empty inventory gives a count of zero. Binding uses the tracked same-file span overlap thresholds and reported keys. Each explicit key selects its unique highest-overlap pair. A highest-overlap tie stays ambiguous. A keyless check can bind only one unique overlapping pair. Bindings record the matched key and overlap. This inventory is neutral and contains no evaluator labels.

## Observations and provenance

- `firstFinal` stores the first identifiable final attempt. For A, the saved reply is the planned final slot. For B/C, a parsed final kind, a clearly labeled malformed final, or an explicit operator observation signals intent. The malformed marker heuristic recognizes an opening JSON object with a leading `"kind":"final-review"` field in raw text or at a fence opener. It never parses a recovered fragment. Opaque or differently formatted earlier replies remain listed under `earlierUnclassified`. Record independent operator observations in `observedFinalTurns` or `observedLockedCaptureFinal` if their intent is known.
- `relayAcceptedFinal` stores the B/C final evidenced by the relay summary, final frame and matching literal receipt. It can fail the shared review schema even when the relay retained it. The relay-accepted view is null for A and for any B/C run without a verified accepted final. A verification lock preserves differing operator and relay bytes separately. An unsent lock retains available raw bytes and its terminal failure. When a first and an accepted final differ by turn or capture, or a first final was never accepted, the comparison flags the discrepancy. Earlier opaque intent also requires a scoring decision. Neither view is selected for scoring.
- The common parser accepts its one complete outer fence or raw JSON and applies no repair. Invalid top-level shapes and malformed UTF-8 or JSON produce invalid observations with the original bytes retained. Invalid or unlocated checks leave other rows available. Unique claims use the offsets of the exact occurrence, with any disagreement from supplied offsets recorded separately. Repeated claims need consistent offsets or a disambiguating paragraph ID. Evidence grounding uses the named snapshot text unit and exact offsets or a unique quote, with work, version and scope from that unit. Identity and support labels remain reviewer-reported. Missing quote evidence supplies no contradiction.
- Draft paragraph coverage and cited-claim coverage are separate in each review. `server` holds separate relay metrics and errors derived from recorded tool events. A server report remains absent when no such report was observed. Server records never fill in or overwrite review rows. Shared review-schema validity applies to every arm. Relay acceptance is recorded separately. A missing relay manifest on an existing run or an inconsistent receipt sets an integrity-failure state. Both final views, where present, are unscoreable and raw bytes remain preserved. Invalid, missing, incomplete, locked and stopped slots retain their planned counts.

The synthetic tests use a multi-file plan and real local B and C relays. Neither the study packets nor actual research-session captures were available for validation.
