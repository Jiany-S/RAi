# Validation two · Arm A

Slot 08 in the full schedule. Reviewer folder `paper-03`. Use the exact attempt ID in the selected freeze.

> **Before you start**
>
> - Close old terminals and clipboard watchers.
> - Open two fresh terminals in the worktree root. Use one for capture and the other for the B/C feeder.
> - For each reply, run the capture command first. Use `send` only after `CAPTURE_DIRECTORY` prints.

## Set up

- Open a fresh incognito window using a paid account. Start a new Temporary chat. Select GPT-6.2 with Medium reasoning effort. Turn memory, web search and research off. Record the visible settings.
- Closing or reloading the window loses the attempt. Keep local artifacts and record the terminal reason.
- Use at most 20 files per message. Confirm and record attachment visibility. Start the 60-minute clock before bootstrap or first delivery. Count every visible response, up to 10.
- Capture, delivery and scoring remain proposed. Use this path only with the agreed freeze, recorded approval and passing actual-session preflight.

## Deliver

**Proposed prompt change. Team agreement is required before any study run.** Use the file path from the `FILE` header and UTF-16 offsets relative to the start of that file's content.

Paste the frozen `instructions-A.txt` once. Attach `combined-draft.txt`, `paragraph-inventory.json`, and `source-corpus.json` from the pinned `paper-03` bundle. Keep its manifest local. Capture the first visible reply and end the attempt. Record the printed capture directory as `captureDirectory` in the operator plan.

## Capture each visible reply

**Recommended for team agreement.** Request one `json`-labeled fenced block per response and keep strict framing. Leave `allowIdenticalBareJson` off. Use the message-level Copy control outside the code box at `WAIT WHOLE` and record which control you used.

In the capture terminal, use one command and a new directory per reply under an existing parent.

```powershell
& ./evals/retrieval-study/capture-reply.ps1 -OutputDirectory "NEW_RESPONSE_DIRECTORY" -ApprovalPath "FROZEN_APPROVAL.json"
```

Wait for `WAIT CODE`, click the code-block Copy, then wait for `WAIT WHOLE` and click whole-message Copy on the same reply. For a reply without a block, start the command with `-NoCodeBlock -ExpectedText "DISTINCTIVE VISIBLE PHRASE"` and use whole-message Copy on the same reply at both `WAIT WHOLE` and `WAIT WHOLE-SECOND`. The phrase must appear in both copies. The helper clears the clipboard before each wait and allows up to ten minutes for a copy. A printed capture directory remains evidence even when the comparator reports failure.

**Proposed, needs team approval.** Before submission, re-copying the same visible first reply is allowed. It never means regenerating the reply. At `CURRENT`, type `code` for the code block, `whole` for the first whole copy, or `second` for the second whole copy in no-code mode. Keep all saved candidates. Type `submit` to compare or `abort` to stop. Enter alone leaves the selection open. If no directory is printed, retain the partial files, record a capture failure and stop.

## Rehearse capture

Use synthetic replies and disposable sessions. [Full capture rehearsal](../RUNBOOK.md#rehearse-capture-before-a-study-attempt)

1. **Missing copy.** Let the second wait time out. Keep the partial files and send nothing.
2. **Wrong directory.** In the practice feeder, check for a retryable path error with no lock or turn use. Retype the printed directory.
3. **Changed copy.** Compare deliberately different synthetic copies. Check for `COPY_MISMATCH` and verify that sending it locks the practice attempt without a turn.
4. **Corrected copy.** In a fresh practice capture, replace the wrong copy from the same visible reply. Keep both candidates. Submit the selection and wait for `CAPTURE_DIRECTORY`.

Practice a **matching pair**, a **mismatched pair** (copy a selection containing the expected phrase for the second copy), and **malformed JSON**. Use made-up data and keep both saved copies and the receipt. [Real-control rehearsal and earlier dry-run failures](../RUNBOOK.md#rehearse-two-whole-message-copies)

## Operator log

| Field                                    | Record |
| ---------------------------------------- | ------ |
| Attempt ID and visible settings          |        |
| Start and end time                       |        |
| Delivery route and attachment visibility |        |
| Response count and capture directories   |        |
| Final intent and terminal reason         |        |
