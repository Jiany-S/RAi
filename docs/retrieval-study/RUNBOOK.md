# Citation-review operator runbook

**Proposed and unagreed.** Capture, delivery, and scoring require team agreement. Use the agreed freeze to identify each attempt, input and instruction file. The December 3 run is development only, slots 01–03 on one paper, and starts only if all gates clear by 13:00 UTC, pending team confirmation of the revised cutoff. Validation slots 04–09 are **NOT RUN**. Record actual-interface delivery and capture preflight before any measured attempt.

## Session setup and schedule

- Open a fresh incognito window using a paid account. Start a new Temporary chat for each attempt. Select GPT-6.2 with Medium reasoning effort. Turn memory, web search and research off. Record the visible settings and stop before delivery if a required setting is unavailable.
- Closing or reloading the window loses the attempt. Keep the local artifacts and record the terminal reason. Use a new attempt ID for any agreed rerun.
- Send at most 20 attachments in any one message. Confirm the interface exposes the delivered files and record any missing visibility.
- Use one 60-minute operator wall clock per attempt, starting before bootstrap or first delivery, whichever comes first. For A record the start and cutoff before delivery. For B/C the feeder records both at startup and prints `MEASURED_DEADLINE_UTC`. Use that cutoff for capture and delivery too.
- At the cutoff, stop new delivery, dispatch and measured capture. Close the helper if it is waiting for a choice. Keep any late-visible reply or unfinished capture in a separate diagnostic folder, outside the measured plan and reply pins. It never replaces the primary outcome.
- Count every in-budget visible response, including invalid replies. The hard limits are 10 responses and 60 minutes. B/C also get 60 calls including bootstrap and at most six requests per response. Use only issued IDs. Aim for the paragraph sweep checkpoint by response 7, reports and exports by 9, and final by 10. These are pacing goals. Keep doing unfinished work while hard budgets permit, and report what remains.

| Schedule                   | Attempt order                                                 |
| -------------------------- | ------------------------------------------------------------- |
| Full nine-attempt schedule | Development A/B/C, validation one B/C/A, validation two C/A/B |
| Development-only schedule  | Development A/B/C, then stop                                  |

Use the [one-day schedule and gate list](run-pack/README.md) and the first three sheets. The historical nine-slot plan stays visible there. Report the three arms as comparisons on one development paper.

## Arm A attachments

**Proposed prompt change. Team agreement is required before any study run.** The combined draft and Arm A instructions specify the path from the `FILE` header and UTF-16 offsets relative to that file's content. [Affected freeze pins](REHEARSAL-AND-FREEZE.md#proposed-arm-a-prompt-and-offset-change)

From the worktree root, build the bundle offline using the frozen draft, paragraph inventory and source snapshot. Use a new output directory beneath ignored results.

```powershell
node --import tsx evals/retrieval-study/arm-a-attachments.ts REVIEWER_FAMILY_DIRECTORY NEW_ATTACHMENT_DIRECTORY
```

Paste the frozen A instructions once. Attach exactly the three pinned files together: `combined-draft.txt`, `paragraph-inventory.json`, and `source-corpus.json`. Keep `manifest.json` local. The combined draft uses path headers and UTF-8 byte lengths. Consume each section by its byte length. File content may contain lines that look like headers. The corpus contains the authorized source units, metadata and access limits.

Set the measured recipe family's `armAManifest` to its repository-relative bundle manifest. The freeze reconstructs the three files from the pinned reviewer inputs and verifies their bytes. End A after capturing its first visible reply. Supply `-AttemptStartedUtc` and `-DeadlineUtc` to the helper. Keep `arm-a-timing.json` with `capture.json` and the copies. It records capture completion and binds the capture record's exact hash. `LATE_CAPTURE_DIRECTORY` reports diagnostic evidence only. Use `study-latex-cite@1` for suggestions. Propose `\cite{key}` immediately before sentence-ending punctuation with verified authors and year. Leave ambiguous placement or missing metadata pending.

## Arms B and C delivery

Use one terminal for the feeder and another for capture. Every B/C start requires the same recorded capture approval used by the comparator and measured freeze. Wait for `READY` before delivery and retain the cutoff printed as `MEASURED_DEADLINE_UTC`.

```powershell
$kit = 'evals/retrieval-study'
node --import tsx "$kit/operate.ts" --session=ATTEMPT_ID --condition=mcp-generic --draft="PATH_TO_DRAFT_JSON" --source-snapshot="PATH_TO_SNAPSHOT_JSON" --capture-approval="PATH_TO_FROZEN_APPROVAL.json"
```

Use `mcp-rai` for C. Paste the frozen instructions once and deliver the exact saved `frame-01.json` using the agreed B/C route. The feeder uses the frozen generic LaTeX cite template and saves the relay artifacts under `results/retrieval-study/sessions/ATTEMPT_ID/`.

## Proposed capture for every reply

**Recommended for team agreement.** Use strict outer framing and leave `allowIdenticalBareJson` off. Follow the [common prompt wording](REHEARSAL-AND-FREEZE.md#recommended-common-reply-format). At `WAIT WHOLE` use the message-level Copy control outside the code box and record which control you used.

Count the visible reply once. Start the helper in the capture terminal with a new output directory under an existing parent. Use the same approval path as the feeder and freeze.

```powershell
& ./evals/retrieval-study/capture-reply.ps1 -OutputDirectory "NEW_RESPONSE_DIRECTORY" -ApprovalPath "PATH_TO_FROZEN_APPROVAL.json" -DeadlineUtc "ATTEMPT_CUTOFF_UTC"
```

1. Wait for `WAIT CODE`, then use the code-block Copy control. Wait for the code byte count and `WAIT WHOLE`, then use whole-message Copy on the same reply. The helper clears the clipboard before each wait, allows up to ten minutes for a copy, and saves its original bytes.
2. If the visible reply has no code block, add `-NoCodeBlock -ExpectedText "DISTINCTIVE VISIBLE PHRASE"` when starting the helper. Choose a distinctive phrase from that reply. Use whole-message Copy at `WAIT WHOLE`, then use it again on the same reply after `WAIT WHOLE-SECOND` prints. Each copy must contain the phrase whether it is one line or many. If the helper rejects a copy, use the intended control again while it waits. After a timeout, keep any partial files and record the failure. The helper checks content and order. Confirm the turn visually.
3. Before submission, you may re-copy the same unchanged visible reply. Regeneration and editing are forbidden. At `CURRENT`, type `code` for the code block, `whole` for the first whole copy, or `second` for the second whole copy in no-code mode. Every candidate remains on disk. Type `submit` to compare the selected copies, or `abort` to stop. Enter alone leaves the selection open. The comparator records any mismatch.
4. For B/C, type `send `, paste the quoted path printed after `CAPTURE_DIRECTORY`, and press Enter. Paste the directory path only. For A, enter that directory as `captureDirectory` in the operator plan.
5. If the helper reports a comparison failure with a printed capture directory, preserve and submit that directory. If it prints no capture directory, keep the raw files, record the capture failure and stop. Never edit reply bytes.

The feeder verifies the record and both hashes. It archives the helper directory, including earlier candidates and partial files, separately from the verified selection. A matching code-block pair sends the code copy. A matching pair of whole-message copies sends the first whole copy. A format failure retains the whole copy and uses one turn with zero response-driven calls. The relay summary includes bootstrap dispatches. A capture failure locks the attempt without a relay turn. After a lock type `stop`. Otherwise wait for `VERIFIED`. Deliver only the exact saved `tool-results` or static `relay-error` frame for the next response when within budget. Verify authorization for the exact attachment or frame hash before every delivery. [Blank authorization records](run-pack/RECORD-TEMPLATES.md) Final and closure frames stay local.

Keep both first exports, records and logs. B/C conversion uses `operatorSession` and `relayRun`. Record known final intent and pin the retained files and records in the conversion freeze. The proposed scoring rule uses the first identifiable final even when invalid. Preserve and flag any earlier ambiguous reply. A conflicting explicit section prevents consistent-grounding credit even when the page matches. Literal quote matching stays a separate observation. [Scoring rules](SCORING.md)

## Rehearse capture before a study attempt

Use synthetic replies and disposable session IDs. The offline tests use injected clipboard readers and writers. For manual practice, use the team's recorded approval for the comparator and feeder. Keep practice artifacts separate from measured ones.

1. **Missing copy.** Start with a short `-TimeoutSeconds` for practice. Save the code copy and let the whole-copy wait time out. Check for `CAPTURE_TIMEOUT_WHOLE` and no `CAPTURE_DIRECTORY`. Keep the partial files and send nothing.
2. **Wrong directory.** Once `CAPTURE_DIRECTORY` prints, try a mistyped path or a file path in the B/C feeder. Check for `CAPTURE_PATH_ERROR`. The attempt stays open and no turn is used. Retype `send` with the printed directory.
3. **Changed copy.** In a disposable rehearsal, use a correctly fenced synthetic whole copy with content that differs from the synthetic code copy. Submit it and check for `COPY_MISMATCH` in the capture record. Sending that directory locks the practice attempt without a relay turn. Keep the files and type `stop`.
4. **Corrected copy.** Use a fresh directory and a fresh practice session if the previous one locked. At `CURRENT`, select `whole` or `code` and copy again from the same visible first reply. Confirm that the older candidate remains saved. Type `submit` and check the comparison before using the printed directory. For B/C, wait for `VERIFIED`. For A, retain the directory in the operator plan.

## Rehearse two whole-message copies

**Diagnostic rehearsal.** Use synthetic replies, disposable practice sessions and strict framing. Start the capture helper with `-NoCodeBlock -ExpectedText "whole-pair rehearsal"` and a fresh output directory for each case. If the visible reply differs from the supplied practice text or has a code box, keep that result and record the setup failure.

For the first two cases, request this made-up reply as one bare line.

```json
{
  "kind": "final-review",
  "coverage": {
    "basis": "self-reported",
    "reportedAssessed": 0,
    "reportedTotal": 0,
    "assessedParagraphIds": [],
    "deferredParagraphIds": [],
    "limitations": []
  },
  "checks": [],
  "limitations": ["whole-pair rehearsal"]
}
```

1. **Matching pair.** At `WAIT WHOLE` use the message's Copy control. At `WAIT WHOLE-SECOND` use the same control on the same visible reply, then type `submit`. Expect both files and a `format-failure / INVALID_FENCE` record. The compact synthetic JSON can parse independently. Strict capture still counts the unfenced reply as invalid in all arms.
2. **Mismatched pair.** Use whole-message Copy the first time. At `WAIT WHOLE-SECOND` select a proper substring of the same visible reply containing `whole-pair rehearsal`, then use the interface or system Copy action for that selection. Submit the two candidates. Expect `COPY_MISMATCH` and both files. B/C should lock without dispatching a turn. A should record a capture failure.
3. **Malformed JSON.** In a fresh practice session, request the line below verbatim as a bare reply. Use whole-message Copy twice, then submit. Expect matching files and a `format-failure` record with parser outcome `INVALID_RESPONSE_JSON`. B/C should retain the original bytes, use one turn and dispatch no tools. A should retain an invalid response.

```text
{"kind":"final-review","limitations":["whole-pair rehearsal"],}
```

Keep byte counts, hashes, outcomes, and session IDs for each case. Equal exports show agreement between the copies. Check the first export against the expected synthetic payload to detect a transformation common to both copies.

In the earlier Arm B dry run, an old clipboard watcher prevented delivery twice. The first attempt timed out and the second was abandoned. A third attempt sent no reply and locked with `DUAL_COPY_RECORD_INVALID` after a missing directory was entered. In the fourth, strict capture counted two replies as `INVALID_RESPONSE_JSON` after receiving byte-identical exports without fence markers. It dispatched no tools in response to those replies and timed out. The saved exports do not establish the visible format or which controls were used. The operator later confirmed that `pair1c` used code-box Copy twice. See the [three confirmed whole-message cases](DUAL-COPY-CAPTURE-PROTOTYPE.md#confirmed-whole-message-copy-evidence) for the current evidence.
