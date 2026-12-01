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
