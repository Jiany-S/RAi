# Validation two · Arm B

Slot 09 in the full schedule. Reviewer folder `paper-03`. Use the exact attempt ID in the selected freeze.

> **Before you start**
>
> - Close old terminals and clipboard watchers.
> - Open two fresh terminals in the worktree root. Use one for capture and the other for the B/C feeder.
> - For each reply, run the capture command first. Use `send` only after `CAPTURE_DIRECTORY` prints.

## Set up

- Open a fresh incognito window using a paid account. Start a new Temporary chat. Select GPT-6.2 with Medium reasoning effort. Turn memory, web search and research off. Record the visible settings.
- Closing or reloading the window loses the attempt. Keep local artifacts and record the terminal reason.
- Use at most 20 files per message. Confirm and record attachment visibility. Start the 60-minute clock before bootstrap or first delivery. Count every visible response, up to 10. Limit B/C to 60 calls including bootstrap.
- Capture, delivery and scoring remain proposed. Use this path only with the agreed freeze, recorded approval and passing actual-session preflight.

## Deliver

Start the feeder from the worktree root. Use the frozen inputs, attempt ID and approval path.

```powershell
node --import tsx evals/retrieval-study/operate.ts --session=FROZEN_ATTEMPT_ID --condition=mcp-generic --draft="FROZEN_DRAFT_JSON" --source-snapshot="FROZEN_SNAPSHOT_JSON" --capture-approval="FROZEN_APPROVAL.json"
```

Wait for `READY`, paste `instructions-B.txt` once and deliver the saved `frame-01.json` by the agreed route. For each visible reply, follow the capture steps below. Type `send `, paste the quoted path printed after `CAPTURE_DIRECTORY`, and press Enter. Paste only the directory path. Wait for `VERIFIED` and the frame. Deliver an exact saved tool-results or static error frame once if the budget allows. Keep final and closure frames local. Use at most six requests per response and only issued IDs. Stop after an accepted final, capture lock or budget limit. After a lock type `stop`. Record `operatorSession` and `relayRun`.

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
