# Citation-review operator runbook

**State:** synthetic kit. Study packet names, contents, bindings, input fit and UI visibility are unverified. Use the agreed freeze to identify all files, settings and attempts. The [real-session preflight](REAL-SESSION-CHECK.md) found that whole-message Copy changed fences while preserving line endings. Code block Copy omitted outside text. No whole-reply export route passed the exact-byte gate. Both long pastes became attachments. Native attachment is a delivery candidate. Capture and delivery are pending agreement and verification for the measured session.

- Use a fresh Temporary chat for each attempt. Record the visible requested model and mode, Medium setting, personalization state and disabled web/research tools. Record any unavailable setting. Use the frozen generic LaTeX cite template in all arms. Run development **A/B/C**, validation one **B/C/A**, validation two **C/A/B**.
- Start the 60-minute clock before bootstrap or first delivery, whichever comes first. Count every visible response, including invalid replies. Use at most 10 responses and 60 minutes. B/C dispatch at most 60 MCP calls including bootstrap. Once calls are exhausted, a final reply still fits if the response and time budgets allow. B/C use up to six tool requests per response and only returned IDs. Aim for the sweep in responses 1–7 and reserve response 10 for final review. The feeder sets `--deadline-ms=3600000 --citation-command=cite`.
- From the worktree root, start B/C once per attempt. Use a new session ID. Wait for `READY` and keep the terminal open.

```powershell
$kit = 'evals/retrieval-study'
node --import tsx "$kit/operate.ts" --session=ATTEMPT_ID --condition=mcp-generic --draft="PATH_TO_DRAFT_JSON" --source-snapshot="PATH_TO_SNAPSHOT_JSON"
```

Use `mcp-rai` for C. The feeder creates `results/retrieval-study/sessions/ATTEMPT_ID/`, a fresh child `relay/`, raw captures, verification receipts and exact stdout frames with SHA-256 receipts. Host draft and snapshot paths are CLI arguments.

| Transfer                               | Delivery                                                                                                                                                                                                                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Operator → A initial                   | **Paste** the frozen A instruction assembly once. **Attach** the frozen raw draft closure, neutral inventory and source exports. Packet-specific delivery is unverified.                                                                                                            |
| Operator → B/C initial                 | **Paste** the frozen assembly (C adds its guidance). Deliver saved `frame-01.json` (bootstrap/catalog/schema) using the same tested route for both arms. **Native attachment is a candidate. Final delivery route is pending.**                                                     |
| Review interface → operator, every arm | **Download** the complete first reply if a native whole-reply export has passed verification. No such export was reported in preflight. Save a unique file per response. Any alternate capture route requires agreement and verification. A stops after saving the final reply.     |
| Operator → relay, B/C                  | Type `send "FULL_PATH_TO_SAVED_REPLY"` and press Enter. This types a path only. Wait for `VERIFIED` and the frame notice before sending the next file. Keep the original export.                                                                                                    |
| Operator → B/C subsequent              | Deliver the exact `tool-results` or static `relay-error` frame in the next UI message. **Native attachment is a candidate. Final delivery route is pending.** Use the same route for B and C and add no prompts. Keep hashes/receipts locally. Final and closure frames stay local. |

A malformed JSON response in B/C is retained byte-for-byte. It consumes one response and dispatches zero tool calls. The relay emits `INVALID_RESPONSE_JSON` and can process a subsequent response in the same session if budget remains. Deliver the static error once using the frozen route. Leave the failed response in its original slot. Never regenerate or edit it.

`CAPTURE_FAILURE` locks the attempt. For invalid UTF-8, either size limit, or an unreadable file, nothing is sent and no relay turn is used. Keep the bytes when readable, and count the visible response in the operator log. A verification failure also locks the attempt. The only accepted command after failure is `stop`. It closes stdin, preserves the relay summary and records `capture-failure` and its code in the operator summary. Keep all partial artifacts.

## Proposed dual-copy capture

**Proposed and unagreed.** Apply the same capture rule in A, B and C if the team approves it and the actual-session preflight passes. Keep each visible response in its original slot and count it once as soon as it appears, including replies that cannot be submitted. Save both copies of that response under a fresh response ID and run the [dual-copy command](DUAL-COPY-CAPTURE-PROTOTYPE.md). With no visible code block, use `--no-code-block` and retain the whole copy. A whole copy that appears to contain an exact block when no code copy is available is a capture failure.

| Capture outcome                         | Arm A                                                                                                                                                                                             | Arms B and C                                                                                                                                                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact whole frame and equal inner bytes | Use `code.reply` for the final reply in the operator plan. The converter checks its review format. End the A attempt.                                                                             | Use `send "FULL_PATH_TO_CODE.reply"`. Wait for `VERIFIED`. Follow the normal relay frame and budget rules.                                                                                                                                    |
| Whole copy fails the exact framing rule | Use `whole.reply` and set `captureDisposition` to `invalid-outer-block` on the A attempt. End the A attempt.                                                                                      | Use `send-invalid "FULL_PATH_TO_WHOLE.reply"`. The feeder and relay retain the original bytes, use one relay turn, dispatch zero calls and emit `INVALID_RESPONSE_JSON`. Wait for `VERIFIED`. Deliver the static error once if budget allows. |
| Capture failure                         | Record the receipt reason in the operator log. Set `captureDisposition` to `capture-failure` and point `reply` at the retained whole copy or its intended path if unavailable. End the A attempt. | Record the receipt reason in the operator log. Type `capture-failure "FULL_PATH_TO_WHOLE.reply"`, using the intended path if unavailable. The feeder records the failure, locks the attempt and uses zero relay turns. Type `stop`.           |

The capture command checks both available raw copies for the relay response byte cap and strict UTF-8, and checks the encoded feeder line cap. A mismatch when there is an exact outer block, an over-limit copy or line, unreadable input or invalid UTF-8 is a capture failure. If the whole copy fails framing, there are no admissible inner bytes to compare. When the copies available for that response pass the size and UTF-8 checks, keep them and record the whole copy as an invalid response. A reply with neither an exact outer block nor a visible code block follows the same invalid-response path with only the whole copy. Keep the capture receipt, original files, feeder and relay records, and operator count. Never normalize, splice, trim or regenerate reply bytes.

The unchanged relay parser rejects outside prose, multiple blocks, mismatched fences and non-JSON prose without a block. It accepts two classes the route rejects: bare valid JSON of any value type, with optional JSON whitespace, and a valid JSON payload in a three-backtick block whose outer whitespace is removed by the parser's trim. The latter includes leading or trailing blank lines, whitespace next to the outer fences, and a BOM outside the block. The comparator records the standalone parser outcome on each format failure. Always use `send-invalid` for that outcome, including when the standalone parser succeeds.

For conversion, use each B/C attempt's existing `operatorSession` and `relayRun` entries. Record the actual final-intent turn or a final-intent locked copy using the existing operator-plan fields when it is identifiable. The converter uses the relay capture event to keep a rejected outer block invalid even if the whole copy parses as JSON. For A, finish the operator plan with the chosen retained file and disposition before sealing it for conversion. Keep each response receipt and both copies beside the attempt records so the capture decision can be reviewed.

## Arm A attachments

Build the bundle offline from the three frozen reviewer files for the family.
The exporter reads `draft.json`, `paragraph-inventory.json`, and
`source-snapshot.json` in the specified reviewer family directory. Use a new
output directory beneath ignored results. For example, from the study worktree:

```powershell
node --import tsx evals/retrieval-study/arm-a-attachments.ts REVIEWER_FAMILY_DIRECTORY NEW_ATTACHMENT_DIRECTORY
```

Paste the frozen A instructions and attach every file listed in the bundle
manifest, including the draft closure, neutral inventory, and
`source-corpus.json`. Keep the `manifest.json` locally as the byte receipt.
Preserve virtual draft path names. The corpus export includes every authorized
text unit, source provenance, the snapshot metadata pool, and the source access
limits. The export makes no passage selection. Verify that the intended
interface can expose all the attachments before the first measured attempt.

Set each measured recipe family's `armAManifest` to the repository-relative
bundle manifest. The freeze reconstructs the bundle from that family's pinned
reviewer files and verifies the manifest and every attachment byte.
