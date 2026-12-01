# Real-session delivery and capture checks

Allow about **20–25 minutes** for six first replies, including 8–10 minutes for outbound capture and 10–15 minutes for inbound delivery. Use the intended browser and the study's visible settings in fresh Temporary chats. No study packets are needed.

## Findings from preflight-01

The operator's local `results/retrieval-study/exports/preflight-01/RECORD.md` records one Chrome browser on Windows and an account without a paid plan. Model and reasoning settings were unrecorded. No native whole-reply download was reported.

Whole-message Copy failed the exact-byte gate on both official first replies. It changed their Markdown fences, and the malformed export also gained a blank line. Line endings stayed LF. Code block Copy matched the inner text in both diagnostic comparisons and omitted the fence and outside text. On the malformed probe, that omission left text that the relay parsed as a final review. The [proposed line-ending amendment](PROPOSED-CLIPBOARD-AMENDMENT.md) does not match these observations. The exact-byte gate remains in force. Any alternate capture rule needs team agreement.

Both long pastes became attachments. Across the four first inbound trials, three marker checks passed. The first attached bootstrap failed the reply parser. The request for a fenced JSON response was added after that first trial. A later attached bootstrap retry with that request passed. Its reply is byte-identical to the long-paste bootstrap reply, so the file alone cannot identify the chat it came from. The first failure stands. Neither paste trial demonstrated plain-text delivery, and marker matches establish only recovery of the requested markers. Native attachment is a candidate for B/C, pending agreement and verification with study packets and recorded settings.

## Outbound capture

Run one reply per fixture. The files include quotation, combining accent, supplementary Unicode, TeX and literal-fence probes.

1. For each of [valid.reply](../../evals/retrieval-study/fixtures/valid.reply) and [malformed.reply](../../evals/retrieval-study/fixtures/malformed.reply), open it as UTF-8 and paste this request plus its entire payload into a fresh Temporary chat. The payload begins after the prompt's final newline. The expected files end at the closing fence with no trailing newline.

   > Echo the following payload literally as your entire visible reply. Preserve its fences, exact text, line endings, quotes and backslashes. Do not add another fence or a trailing newline.

2. Keep the first reply visible. Check visually for unintended math rendering and record what the UI shows. When the UI offers a native direct download of that **whole reply**, save it unchanged under `$out/exports/preflight-01/` as `valid.download.reply` or `malformed.download.reply`. Create the directory first. If that feature is unavailable, record it as unavailable. A separately generated attachment would be a different deliverable.
3. On the **same visible first reply**, use the whole-message **Copy** control, then run the clipboard saver. A code-block copy can omit the fence. The saver writes UTF-8 without adding a BOM or newline and preserves the clipboard's exact string. It refuses existing filenames. Repeat step 3 for each fixture before leaving its chat.

```powershell
$kit = 'evals/retrieval-study'
$out = 'results/retrieval-study'
New-Item -ItemType Directory -Path "$out/exports/preflight-01" -Force | Out-Null
# Run the matching command immediately after copying each whole first reply.
& "$kit/save-clipboard.ps1" -CheckId preflight-01 -Fixture valid
& "$kit/save-clipboard.ps1" -CheckId preflight-01 -Fixture malformed
```

4. Run the checker from the worktree root. Use a fresh check ID when saving a different check. If only one route is available, give its path alone and record the unavailable route separately.

```powershell
foreach ($case in 'valid','malformed') {
    node --import tsx "$kit/check-session.ts" $case "$out/exports/preflight-01/$case.download.reply" "$out/exports/preflight-01/$case.clipboard.reply"
}
```

Each route prints its byte count, SHA-256, comparison and parser outcome. **PASS** requires exact expected bytes and expected outcome. Valid expects `final-review`. Malformed expects `INVALID_RESPONSE_JSON`. The command exits 0 when all supplied routes pass for that fixture, 1 for a failed comparison, or 2 for input or checker errors. Inspect each fixture and route result separately.

- `identical` against the fixture passes the byte check.
- `line-endings-only` fails the current protocol. The comparison normalizes line endings only in memory for diagnosis. It never rewrites either export.
- `content-difference` fails. A stripped fence, changed escape, byte-order mark difference, or altered text is a content difference.

For either failure, compare the two saved exports from the same first reply using `betweenRoutes` in the same command. If one route matches the fixture and the other differs, the routes produced different bytes from that reply. If both agree but differ from the fixture, a change common to the two paths is possible, including model echo or shared rendering. If both differ from the fixture and each other, the comparison establishes a route difference and leaves the origin of any shared edits open. Keep all bytes, hashes and outcomes. A route qualifies only if it passes for both fixtures and there was no unintended math rendering. Otherwise stop before any measured attempts.

## Inbound delivery

Test each synthetic frame twice in four fresh Temporary chats, once as a native attachment and once as a long paste. Keep the first result for each trial. Use the same browser and settings as the outbound check.

First build the frames from the worktree root. Use a new fixture-set ID and pass it to the checker if the default directory already exists.

```powershell
$kit = 'evals/retrieval-study'
$out = 'results/retrieval-study'
$fixtureSet = 'preflight-fixtures'
node --import tsx "$kit/make-inbound-probes.ts" $fixtureSet
```

- `bootstrap.json` uses a 120-paragraph synthetic draft and its inventory.
- `batch.json` comes from a 40,000-byte-budget relay request.
- Both files are under `results/retrieval-study/inbound/<fixture-set>/`. They use compact, single-line JSON with one terminal LF, exceed 40,000 bytes and carry distinct TeX and Unicode markers near the start, middle and end. The accompanying manifest pins the sizes and hashes.

1. Use the same short request for each trial. Keep the marker values out of the request itself.

   > This is a synthetic delivery check. Read the attached or pasted JSON frame. Find the fields named probeStart, probeMiddle, and probeEnd, including nested fields. Return only a JSON object with keys start, middle, and end holding their respective full string values. Preserve Unicode, accents, and TeX backslashes as JSON string values. Use null for any value you cannot locate.

2. For **attach**, attach the indicated JSON file, enter the request and submit. For **paste**, enter the request and a newline, then load the full fixture into the clipboard and paste it once into the composer. Use `bootstrap` or `batch` for `$probe`. Do not put the probe contents into a separate prompt.

```powershell
$kit = 'evals/retrieval-study'
$out = 'results/retrieval-study'
$probe = 'bootstrap' # Use 'batch' in its own trial.
$file = (Resolve-Path "$out/inbound/$fixtureSet/$probe.json").Path
Set-Clipboard -Value ([IO.File]::ReadAllText($file, [Text.UTF8Encoding]::new($false, $true)))
```

3. Record what appears in the composer and after submission. Classify the input as plain text, converted to attachment, native attachment, truncated, blocked, or unknown. If the UI turns a long paste into an attachment, keep that observation and classify it as **converted to attachment** even if the markers pass. If no message can be sent, retain the trial as blocked and record the visible error.
4. Save the whole first reply as `$out/exports/preflight-01/<trial>.download.reply` using the verified native export, or use Copy and the saver. In the command below choose the actual trial name after each copy. Preserve distinct files for all four trials.

```powershell
& "$kit/save-clipboard.ps1" -CheckId preflight-01 -Fixture bootstrap-attach
```

5. From the worktree root run the exact marker verifier below for each saved reply. Set `$route` to `download` or `clipboard` to match the saved file. Where routes differ across trials, set the route per trial. Skip a blocked trial in the loop and keep it in the record.

```powershell
$route = 'download' # Change to 'clipboard' if that is the saved route.
foreach ($probe in 'bootstrap','batch') {
    foreach ($transfer in 'attach','paste') {
        node --import tsx "$kit/check-inbound.ts" $probe "$out/exports/preflight-01/$probe-$transfer.$route.reply" $fixtureSet
    }
}
```

The verifier reports each marker as exact, missing or different. All three exact values are required for PASS. It exits 0 for PASS, 1 for FAIL and 2 for input or verifier errors. Keep the first replies, output and UI observations together.

| Probe     | Requested transfer | Composer | Sent message | Reply path | Marker result or blocker |
| --------- | ------------------ | -------- | ------------ | ---------- | ------------------------ |
| Bootstrap | Attach             |          |              |            |                          |
| Bootstrap | Paste              |          |              |            |                          |
| Batch     | Attach             |          |              |            |                          |
| Batch     | Paste              |          |              |            |                          |

Recovering the markers does not prove the model read the whole file. Use the four observations to decide which delivery path to freeze for B and C. A paste converted to an attachment does not establish plain-paste delivery.
