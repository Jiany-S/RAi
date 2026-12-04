# Development · Arm A

**December 3 development run.** The revised 13:00 UTC cutoff is pending team confirmation. Use only if it is confirmed and every gate clears. [Schedule and gates](README.md)

Slot 01 in the full schedule. Reviewer folder `paper-01`. Use the exact attempt ID in the selected freeze.

> **Before you start**
>
> - Close old terminals and clipboard watchers.
> - Open two fresh terminals in the worktree root. Use one for capture and the other for the B/C feeder.
> - For each reply, run the capture command first. Use `send` only after `CAPTURE_DIRECTORY` prints.

## Set up

- Open a fresh incognito window using a paid account. Start a new Temporary chat. Select GPT-6.2 with Medium reasoning effort. Turn memory, web search and research off. Record the visible settings.
- Closing or reloading the window loses the attempt. Keep local artifacts and record the terminal reason.
- Use at most 20 files per message. Confirm and record attachment visibility. Use one 60-minute clock starting before bootstrap or first delivery. Count every in-budget visible response, up to 10.
- Capture, delivery and scoring remain proposed. Use this path only with the agreed freeze, recorded approval and passing actual-session preflight.

- At 60 minutes stop new delivery, dispatch and measured capture. Keep late material separately as diagnostics. It cannot replace the primary outcome.
- Verify authorization for each exact attachment or relay frame hash before delivery. [Blank records](RECORD-TEMPLATES.md)

## Deliver

**Proposed prompt change. Team agreement is required before any study run.** Use the file path from the `FILE` header and UTF-16 offsets relative to the start of that file's content.

Before attaching or pasting, record the UTC start and cutoff (start + 60 minutes). Pass both times to the capture helper. Keep its `arm-a-timing.json` beside `capture.json` and pin it in the conversion freeze's `replies`. Use `study-latex-cite@1`: `\cite{key}` before terminal punctuation, with verified authors and year. Leave missing or ambiguous cases pending.

Paste the frozen `instructions-A.txt` once. Attach `combined-draft.txt`, `paragraph-inventory.json`, and `source-corpus.json` from the pinned `paper-01` bundle. Keep its manifest local. Capture the first visible reply and end the attempt. Record the printed capture directory as `captureDirectory` in the operator plan.

## Capture each visible reply

**Recommended for team agreement.** Request one `json`-labeled fenced block per response and keep strict framing. Leave `allowIdenticalBareJson` off. Use the message-level Copy control outside the code box at `WAIT WHOLE` and record which control you used.

In the capture terminal, use one command and a new directory per reply under an existing parent.

```powershell
& ./evals/retrieval-study/capture-reply.ps1 -OutputDirectory "NEW_RESPONSE_DIRECTORY" -ApprovalPath "FROZEN_APPROVAL.json" -AttemptStartedUtc "ATTEMPT_START_UTC" -DeadlineUtc "ATTEMPT_CUTOFF_UTC"
```

Wait for `WAIT CODE`, click the code-block Copy, then wait for `WAIT WHOLE` and click whole-message Copy on the same reply. For a reply without a block, start the command with `-NoCodeBlock -ExpectedText "DISTINCTIVE VISIBLE PHRASE"` and use whole-message Copy on the same reply at both `WAIT WHOLE` and `WAIT WHOLE-SECOND`. The phrase must appear in both copies. The helper clears the clipboard before each wait and allows up to ten minutes for a copy. A printed capture directory remains evidence even when the comparator reports failure. `LATE_CAPTURE_DIRECTORY` is diagnostic only and cannot replace a primary reply.

Before submission, you may re-copy the same unchanged visible reply. Regeneration and editing are forbidden. At `CURRENT`, type `code` for the code block, `whole` for the first whole copy, or `second` for the second whole copy in no-code mode. Keep all saved candidates. Type `submit` to compare or `abort` to stop. Enter alone leaves the selection open. If no directory is printed, retain the partial files, record a capture failure and stop.

## Rehearse capture

Use synthetic replies and disposable sessions. [Full capture rehearsal](../RUNBOOK.md#rehearse-capture-before-a-study-attempt)

1. **Missing copy.** Let the second wait time out. Keep the partial files and send nothing.
2. **Wrong directory.** In the practice feeder, check for a retryable path error with no lock or turn use. Retype the printed directory.
3. **Changed copy.** Compare deliberately different synthetic copies. Check for `COPY_MISMATCH` and verify that sending it locks the practice attempt without a turn.
4. **Corrected copy.** In a fresh practice capture, replace the wrong copy from the same visible reply. Keep both candidates. Submit the selection and wait for `CAPTURE_DIRECTORY`.

Practice a **matching pair**, a **mismatched pair** (copy a selection containing the expected phrase for the second copy), and **malformed JSON**. Use made-up data and keep both saved copies and the receipt. [Real-control rehearsal and earlier dry-run failures](../RUNBOOK.md#rehearse-two-whole-message-copies)

## Operator log

**Scoring proposed pending agreement.** Preserve and flag earlier ambiguous replies. The first identifiable final stays primary even if invalid. A conflicting explicit section prevents consistent-grounding credit even when the page matches. Literal quote matching stays a separate observation.

| Field                                    | Record |
| ---------------------------------------- | ------ |
| Attempt ID and visible settings          |        |
| UTC start, cutoff and end time           |        |
| Delivery route and attachment visibility |        |
| Response count and capture directories   |        |
| Final intent and terminal reason         |        |
