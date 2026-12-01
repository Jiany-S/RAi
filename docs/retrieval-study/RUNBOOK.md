# Citation-review operator runbook

**Proposed and unagreed.** Capture, delivery, and scoring require team agreement. Use the agreed freeze to identify each family, attempt, input and instruction file. Record actual-interface delivery and capture preflight before any measured attempt.

## Session setup and schedule

- Open a fresh incognito window using a paid account. Start a new Temporary chat for each attempt. Select GPT-6.2 with Medium reasoning effort. Turn memory, web search and research off. Record the visible settings and stop before delivery if a required setting is unavailable.
- Closing or reloading the window loses the attempt. Keep the local artifacts and record the terminal reason. Use a new attempt ID for any agreed rerun.
- Send at most 20 attachments in any one message. Confirm the interface exposes the delivered files and record any missing visibility.
- Start the 60-minute clock before bootstrap or first delivery, whichever comes first. Count every visible response, including invalid replies. Limit the attempt to 10 responses and 60 minutes. B/C use at most 60 calls including bootstrap and up to six requests per response, using only issued IDs. Aim to finish the sweep in responses 1–7.

| Schedule                   | Attempt order                                                 |
| -------------------------- | ------------------------------------------------------------- |
| Full nine-attempt schedule | Development A/B/C, validation one B/C/A, validation two C/A/B |
| Development-only schedule  | Development A/B/C, then stop                                  |

Use the [attempt sheets](run-pack/README.md) for the selected schedule. Record the schedule before starting. Development-only results apply to that family.

## Arm A attachments

**Proposed prompt change. Team agreement is required before any study run.** The combined draft and Arm A instructions specify the path from the `FILE` header and UTF-16 offsets relative to that file's content. [Affected freeze pins](REHEARSAL-AND-FREEZE.md#proposed-arm-a-prompt-and-offset-change)

From the worktree root, build the bundle offline using the frozen draft, paragraph inventory and source snapshot. Use a new output directory beneath ignored results.

```powershell
node --import tsx evals/retrieval-study/arm-a-attachments.ts REVIEWER_FAMILY_DIRECTORY NEW_ATTACHMENT_DIRECTORY
```

Paste the frozen A instructions once. Attach exactly the three pinned files together: `combined-draft.txt`, `paragraph-inventory.json`, and `source-corpus.json`. Keep `manifest.json` local. The combined draft uses path headers and UTF-8 byte lengths. Consume each section by its byte length. File content may contain lines that look like headers. The corpus contains the authorized source units, metadata and access limits.

Set each measured recipe family's `armAManifest` to its repository-relative bundle manifest. The freeze reconstructs the three files from the pinned reviewer inputs and verifies their bytes. End A after capturing its first visible reply.

## Arms B and C delivery

Use one terminal for the feeder and another for capture. Every B/C start requires the same recorded capture approval used by the comparator and measured freeze. Wait for `READY` before delivery.

```powershell
$kit = 'evals/retrieval-study'
node --import tsx "$kit/operate.ts" --session=ATTEMPT_ID --condition=mcp-generic --draft="PATH_TO_DRAFT_JSON" --source-snapshot="PATH_TO_SNAPSHOT_JSON" --capture-approval="PATH_TO_FROZEN_APPROVAL.json"
```

Use `mcp-rai` for C. Paste the frozen instructions once and deliver the exact saved `frame-01.json` using the agreed B/C route. The feeder uses the frozen generic LaTeX cite template and saves the relay artifacts under `results/retrieval-study/sessions/ATTEMPT_ID/`.

## Proposed capture for every reply

**Proposed bare-JSON option, pending team agreement.** Strict outer framing remains the default. Use `allowIdenticalBareJson: true` only in the agreed capture approval. It allows two byte-identical unfenced copies when the relay parser succeeds. An unfenced parse failure is still an invalid response. Use the same approval for every arm and the freeze.

Count the visible reply once. Start the helper in the capture terminal with a new output directory under an existing parent. Use the same approval path as the feeder and freeze.

```powershell
& ./evals/retrieval-study/capture-reply.ps1 -OutputDirectory "NEW_RESPONSE_DIRECTORY" -ApprovalPath "PATH_TO_FROZEN_APPROVAL.json"
```

1. Wait for `WAIT CODE`, then use the code-block Copy control. Wait for the code byte count and `WAIT WHOLE`, then use whole-message Copy on the same reply. The helper clears the clipboard before each wait, allows up to ten minutes for a copy, and saves its original bytes.
2. If the visible reply has no code block, add `-NoCodeBlock -ExpectedText "DISTINCTIVE VISIBLE PHRASE"` when starting the helper and use only whole-message Copy. Choose a distinctive phrase from that reply. Both single-line and multiline no-code copies must contain it. If the helper rejects a copy, use the intended control again while it waits. After a timeout, keep any partial files and record the failure. The helper checks content and order. Confirm the turn visually.
3. **Proposed, needs team approval.** Before submission, re-copying the same visible first reply is allowed. It never means regenerating the reply. At `CURRENT`, type `code` (when applicable) or `whole` to replace a wrong copy. Every candidate remains on disk. Type `submit` to compare the selected copies, or `abort` to stop. Enter alone leaves the selection open. The comparator records any mismatch.
4. For B/C, type `send `, paste the quoted path printed after `CAPTURE_DIRECTORY`, and press Enter. Paste the directory path only. For A, enter that directory as `captureDirectory` in the operator plan.
5. If the helper reports a comparison failure with a printed capture directory, preserve and submit that directory. If it prints no capture directory, keep the raw files, record the capture failure and stop. Never edit reply bytes.

The feeder verifies the record and both hashes. It archives the helper directory, including earlier candidates and partial files, separately from the verified selection. A match sends the code copy. A format failure retains the whole copy, uses one turn and dispatches zero calls. A capture failure locks the attempt without a relay turn. After a lock type `stop`. Otherwise wait for `VERIFIED`. Deliver only the exact saved `tool-results` or static `relay-error` frame for the next response when within budget. Final and closure frames stay local.

Keep both first exports, records and logs. B/C conversion uses `operatorSession` and `relayRun`. Record known final intent and pin the retained files and records in the conversion freeze. The proposed scoring rule uses the first identifiable final. [Scoring rules](SCORING.md)

## Rehearse capture before a study attempt

Use synthetic replies and disposable session IDs. The offline tests use injected clipboard readers and writers. For manual practice, use the team's recorded approval for the comparator and feeder. Keep practice artifacts separate from measured ones.

1. **Missing copy.** Start with a short `-TimeoutSeconds` for practice. Save the code copy and let the whole-copy wait time out. Check for `CAPTURE_TIMEOUT_WHOLE` and no `CAPTURE_DIRECTORY`. Keep the partial files and send nothing.
2. **Wrong directory.** Once `CAPTURE_DIRECTORY` prints, try a mistyped path or a file path in the B/C feeder. Check for `CAPTURE_PATH_ERROR`. The attempt stays open and no turn is used. Retype `send` with the printed directory.
3. **Changed copy.** In a disposable rehearsal, use a correctly fenced synthetic whole copy with content that differs from the synthetic code copy. Submit it and check for `COPY_MISMATCH` in the capture record. Sending that directory locks the practice attempt without a relay turn. Keep the files and type `stop`.
4. **Corrected copy.** Use a fresh directory and a fresh practice session if the previous one locked. At `CURRENT`, select `whole` or `code` and copy again from the same visible first reply. Confirm that the older candidate remains saved. Type `submit` and check the comparison before using the printed directory. For B/C, wait for `VERIFIED`. For A, retain the directory in the operator plan. **Re-copying remains proposed and requires team approval.**
