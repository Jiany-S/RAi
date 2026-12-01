# Dual-copy capture proposal

**Proposed and unagreed.** The proposed route is `whole-message-code-copy-exact`.

The local command requires a recorded team decision before reading either copy. The JSON record must name this exact `route`, set `approved` to `true`, and provide the decision identifier in `record` using 1–128 letters, digits, periods, underscores or hyphens and starting with a letter or digit. Use the same record for the command and the measured freeze. Confirm the scope of the decision separately.

From the study worktree, save the whole-message Copy and the code-block Copy from the same visible response as separate UTF-8 files. Retain the original exports and use a new output directory whose parent already exists.

```powershell
node --import tsx evals/retrieval-study/dual-copy-capture.ts APPROVAL.json WHOLE.reply CODE.reply NEW_OUTPUT_DIR
```

When the response displays no code block, use `--no-code-block` in place of `CODE.reply`. With multiple blocks, save the first displayed code block for diagnosis. The whole-message copy determines whether there is one exact outer block.

The opening line uses three or more backticks with an optional lowercase `json` label. The closing line has exactly the same number of backticks and ends at end of file. There is no leading or trailing space, blank line, BOM or prose outside the block. An inner line starting with at least as many backticks as the opener invalidates the framing. Shorter runs and inline backticks are allowed. The line breaks immediately after the opener and before the closer are framing and may be LF or CRLF. Every inner byte must match the code copy, including interior line endings and any final newline in the payload.

**Proposed bare-JSON option, pending team agreement.** A Boolean `allowIdenticalBareJson: true` in the same route approval permits identical UTF-8 whole and code copies with no outer fence when the relay parser can parse those bytes. Strict framing remains the default when the field is absent or false. A single copy, byte mismatch, fenced copy, or parse error cannot use the exception. Save the exact bytes in both modes. An unfenced reply that fails parsing remains an invalid response.

The command retains readable copies as `whole.reply` and `code.reply` and records the decision identifier, outcome, byte counts and SHA-256 hashes in `capture.json`. An absent copy has a null receipt. Use the outcome in the receipt to choose the next step. The command exits 0 when it classifies an accepted copy or an invalid reply, 1 for disabled or capture failure, and 2 for command or output errors. Retain the source files and any partial artifacts after an I/O error. The command works with local files and leaves their contents intact.

Prior preflight showed that whole-message Copy rewrote fences and added a blank line to one trial. Code-block Copy omitted outside text in the malformed trial. A diagnostic comparison accepted a plain-fence pair with matching inner bytes and classified the malformed pair as invalid. Equal copies can both contain the same truncation or transformation, or come from the wrong turn. Comparing them verifies agreement under the stated rule.

Before any measured use, repeat the valid and malformed fixtures in the intended review interface using the proposed controls and saver. Record the browser and version, visible settings, turn, copy actions, receipts, any unintended math rendering and any native whole-reply download. Show that the valid fixture preserves known inner bytes including literal backticks and escapes. Show that the malformed fixture preserves outside text in the whole copy and is recorded as invalid even if its code copy parses. Check no-block and parser-accepted invalid framing as well.

Verify inbound delivery separately in fresh sessions. Test native attachment and long paste for bootstrap and batch, record the actual delivery path, compare all three markers, and keep failures and retries as separate trials. Test the agreed route on the intended study inputs and settings before measured use.

See the [operator steps and parser exceptions](RUNBOOK.md#proposed-capture-for-every-reply) and the [freeze gate](REHEARSAL-AND-FREEZE.md#proposed-dual-copy-freeze-gate).

After classification, send the capture directory to the proposal-enabled feeder for B/C. For A, place that directory in the operator plan as `captureDirectory`. Both paths verify the record and recompute the outcome from the retained copies. Keep the per-response directories and any feeder-staged copies with the attempt records.
