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

**Proposed and unagreed.** Use this route only if the team approves it and the actual-session preflight passes. Count every visible response once in its original slot. Save the whole-message copy and the code-block copy in separate files, then run the [dual-copy command](DUAL-COPY-CAPTURE-PROTOTYPE.md) into a new per-response directory. With no visible code block, pass `--no-code-block`.

For B/C, add `--capture-approval="FULL_PATH_TO_APPROVAL.json"` when starting the feeder. Use the same recorded decision for the comparator, feeder and measured freeze. Enter `send "FULL_PATH_TO_CAPTURE_DIRECTORY"` for each visible response and wait for the feeder result. The feeder keeps a per-turn copy of the directory, verifies both hashes and recomputes the disposition before selecting the bytes. The ordinary file-path command applies to the existing routes.

| Recorded outcome                        | Arm A                                                                                                                                  | Arms B and C                                                                                                                                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact whole frame and equal inner bytes | Set `captureDirectory` on the A attempt and end the attempt. Conversion reads the verified code copy.                                  | The feeder sends the code copy. Wait for `VERIFIED` and follow the relay frame.                                                                                                                     |
| Whole copy fails exact framing          | Set `captureDirectory` and end the attempt. Conversion retains the whole copy as an invalid final.                                     | The feeder submits the whole copy as invalid. It consumes one turn and dispatches zero calls. Wait for `VERIFIED` and deliver the static error once if budget allows.                               |
| Capture failure                         | Set `captureDirectory`, keep the evidence and end the attempt. Record the receipt reason and the visible response in the operator log. | The feeder records the failure and locks the attempt without a relay turn. Keep the evidence, record the visible response and type `stop`. A missing or inconsistent record also locks the attempt. |

An exact outer block with no retained code copy fails capture. Mismatched inner bytes, unreadable inputs, invalid UTF-8 and either size limit also fail capture. A bounded, valid UTF-8 whole copy that fails framing is an invalid reply, including plain prose with no visible block. Preserve raw and retained bytes, the record and feeder artifacts throughout.

The relay parser accepts bare valid JSON and can accept whitespace or a BOM surrounding a three-backtick block. The route still classifies those whole replies as invalid. The feeder makes that decision from the verified capture record. Conversion rejects changes to the record, disposition or selected bytes for the retained response.

For A, replace the ordinary `reply` entry with `captureDirectory` in the operator plan. For B/C, retain the existing `operatorSession` and `relayRun`. The converter verifies the saved capture directories against the operator and relay records. Use the existing final-intent fields when the operator can identify intent. Pin the retained files and records in the conversion freeze with the plan.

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
