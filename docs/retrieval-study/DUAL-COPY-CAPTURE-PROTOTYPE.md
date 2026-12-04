# Dual-copy capture proposal

**Recommended for team agreement.** Keep the strict `whole-message-code-copy-exact` route and request one `json`-labeled fenced block per response. The rename to `dual-copy-exact` is dropped.

The local command requires a recorded team decision before reading either copy. The JSON record must name this exact `route`, set `approved` to `true`, and provide the decision identifier in `record` using 1–128 letters, digits, periods, underscores or hyphens and starting with a letter or digit. Use the same record for the command and the measured freeze. Confirm the scope of the decision separately.

From the study worktree, save the whole-message Copy and the code-block Copy from the same visible response as separate UTF-8 files. Retain the original exports and use a new output directory whose parent already exists.

```powershell
node --import tsx evals/retrieval-study/dual-copy-capture.ts APPROVAL.json WHOLE.reply CODE.reply NEW_OUTPUT_DIR
```

When the response displays no code block, save two whole-message copies from the same visible response. Use the [capture helper](RUNBOOK.md#proposed-capture-for-every-reply) or pass `SECOND_WHOLE.reply` instead of `CODE.reply` and append `--whole-pair` to the command. Both files must match exactly. A mismatch is a capture failure. For a matching whole pair, the relay parser reads the first full copy directly. With multiple blocks, save the first displayed code block for diagnosis. The whole-message copy determines whether there is one exact outer block.

The opening line uses three or more backticks with an optional lowercase `json` label. The closing line has exactly the same number of backticks and ends at end of file. There is no leading or trailing space, blank line, BOM or prose outside the block. An inner line starting with at least as many backticks as the opener invalidates the framing. Shorter runs and inline backticks are allowed. The line breaks immediately after the opener and before the closer are framing and may be LF or CRLF. Every inner byte must match the code copy, including interior line endings and any final newline in the payload.

Keep `allowIdenticalBareJson` omitted or false. The experimental option remains available to existing byte-level tests and is no longer proposed for enabling. If the fenced reply and code copy match but the inner JSON is malformed, retain both exports and record `format-failure / INVALID_RESPONSE_JSON`. The relay uses one turn without response-driven tool dispatches. The classifier checks bytes. The operator records which Copy control supplied them.

The command retains readable copies as `whole.reply` and either `code.reply` or `second-whole.reply` and records the decision identifier, outcome, byte counts and SHA-256 hashes in `capture.json`. A whole-pair receipt records `wholePair: true` and the `secondWhole` pin. An absent copy has a null receipt. Use the outcome in the receipt to choose the next step. The command exits 0 when it classifies an accepted copy or an invalid reply, 1 for disabled or capture failure, and 2 for command or output errors. Retain the source files and any partial artifacts after an I/O error. The command works with local files and leaves their contents intact.

## Confirmed whole-message Copy evidence

Only the following operator-confirmed cases support the recommendation. The strict outcomes below were reproduced offline on byte-for-byte fixture copies with `allowIdenticalBareJson: false`.

| Rehearsal      | Visible reply and exports                                                                                                                                            | Strict outcome                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `pairA-120057` | Fenced JSON. Code copy 55 bytes. Whole-message copy 63 bytes, with plain outer fences around the exact code bytes.                                                   | Accepted, `code.reply`.                                                        |
| `pair1k2`      | Fenced JSON. Code copy 1,092 bytes. Whole-message copy 1,100 bytes, with plain outer fences around the exact code bytes. The code bytes match the reference payload. | Accepted, `code.reply`.                                                        |
| `pairB-120232` | Multiline plain text. Two identical 67-byte whole-message copies contain Markdown line-ending backslashes and `&#x20;` entities.                                     | Format failure, `INVALID_FENCE`. Relay parser outcome `INVALID_RESPONSE_JSON`. |

The earlier exports have uncertain Copy-control attribution. The operator confirmed that `pair1c` used code-box Copy twice. That case stays in the byte-level tests.

Before any measured use, repeat the valid and malformed fixtures in the intended review interface using the proposed controls and saver. Record the browser and version, visible settings, turn, copy actions, receipts, any unintended math rendering and any native whole-reply download. Show that the valid fixture preserves known inner bytes including literal backticks and escapes. Show that the malformed fixture preserves outside text in the whole copy and is recorded as invalid even if its code copy parses. Check no-block and parser-accepted invalid framing as well.

Verify inbound delivery separately in fresh sessions. Test native attachment and long paste for bootstrap and batch, record the actual delivery path, compare all three markers, and keep failures and retries as separate trials. Test the agreed route on the intended study inputs and settings before measured use.

See the [operator steps and parser exceptions](RUNBOOK.md#proposed-capture-for-every-reply) and the [freeze gate](REHEARSAL-AND-FREEZE.md#proposed-dual-copy-freeze-gate).

After classification, send the capture directory to the proposal-enabled feeder for B/C. For A, place that directory in the operator plan as `captureDirectory`. Both paths verify the record and recompute the outcome from the retained copies. Keep the per-response directories and any feeder-staged copies with the attempt records.
