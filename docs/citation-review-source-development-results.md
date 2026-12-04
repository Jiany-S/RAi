# Citation-review source development results

A native ChatGPT section review now produces an inspected citation preview and usable accepted
TeX/BibTeX copies through both active and saved downloads. This is engineering acceptance with
scripted browser decisions. Real researcher acceptance remains untested.

The separate first frozen local subscription-proxy comparison failed. Both masked provisional model judges rated all
three ordinary GPT first reports acceptable and all three RAi attempts failed because no final
report arrived. An exposed repair completed one section and tied the ordinary baseline.
Neither comparison established an overall quality or efficiency advantage.

## First frozen comparison

The December 3 local subscription-proxy comparison pinned code `f37d50512500acf0f9d7ee6c2bf668681333a354` and ran
one first attempt per arm on SWMManywhere, MultiVae and abspy. Both arms used the same requested
`gpt-6.2-sol` model at `xhigh` reasoning in isolated Codex subscription CLI contexts. The
ordinary baseline had a competent common review prompt, generic lexical search and bounded
source reads. Both arms received the same whole selected section, two neighboring paragraphs,
linked bibliography, permitted text and identity records. RAi used the actual 20-tool owned MCP
SDK catalog against a fixture owner. This was a local subscription proxy comparison.

The limits were 12 model actions, 24 logical tool calls, 8 source operations and 900 seconds per
arm. Both judges used the same frozen rubric, allowed ties, and received masked first reports
or explicit failure states. Published citation deletion created the task. Citation necessity and
support were judged separately from published placement and exact quote matching.

| Family           | Arm      | Both judges | Actions | Tool calls | Source ops | Elapsed (s) | Observed input + output tokens | Dispatches with unknown usage |
| ---------------- | -------- | ----------- | ------: | ---------: | ---------: | ----------: | -----------------------------: | ----------------------------: |
| F01 SWMManywhere | Ordinary | Acceptable  |       3 |          5 |          5 |     839.706 |                         71,039 |                             0 |
| F01 SWMManywhere | RAi      | Failed      |       8 |         13 |          8 |     900.156 |                        546,722 |                             1 |
| F02 MultiVae     | Ordinary | Acceptable  |       2 |          4 |          4 |     469.752 |                         54,403 |                             0 |
| F02 MultiVae     | RAi      | Failed      |       6 |         17 |          7 |     900.077 |                        516,912 |                             1 |
| F03 abspy        | Ordinary | Acceptable  |       2 |          3 |          3 |      71.806 |                         45,442 |                             0 |
| F03 abspy        | RAi      | Failed      |       6 |         14 |          7 |     901.749 |                        355,726 |                             1 |

RAi assessed 2/2, 4/4 and 2/2 selected paragraphs and delivered zero previews and zero final
reports. Every RAi attempt hit the model deadline. Provider capacity retries affected all
three RAi attempts and two ordinary attempts. F01 also spent three evidence calls on
invalid input when gap inspection did not accept the previously returned source-window
receipt. These observations identify distinct workflow and provider problems. The trace
cannot isolate their effects on completion.

Observed input plus output totalled **170,884 ordinary** and **1,419,360 RAi** tokens, with
three RAi dispatches missing usage. Failed and retried provider attempts may add unobserved
usage. Actions and tool calls exclude deterministic setup. Each run listed the catalog once
and the RAi arm made one deterministic initial open. Source operations are a subset of
logical tool calls. Elapsed time starts after setup and includes final capture. Scheduled
provider delays do not establish actual retry wait, provider inference time or author time.

Shared corpus preparation made 58 recorded public HTTP attempts, including format probes
and source prefetch. The frozen arms made zero source HTTP requests during review. The supplied
bundle was prepared by developers from permitted public text units. It bounds available evidence
to those units. Its metadata is replayed from the uploaded snapshot and carries no fresh
identity attestation.

## Exposed F01 repair

The separate repair pair pinned `197d4199320df84a8a6f161c8a19bcf0e13d6380` and retained the
same F01 materials, common task and budgets. The package added retained-window promotion,
generic missing-credit previews and a model-facing projection of duplicate observations. The
projection replaces a sole plain duplicate JSON block with a reference and avoids
repeating an identical setup open. It keeps the full catalog, raw results and source windows. The SDK
catalog advertises the exact gap input. The audit checks the receipt path if used while
directly inspected evidence remains eligible for task acceptance.

Both arms delivered acceptable first reports. Both judges scored a tie with one grounded
actionable change, zero false corrections on controls and zero serious unsupported changes
per arm. This is one exposed repair result with several changes exercised together. It reused the shared
corpus and made zero new acquisition or in-run source HTTP requests.

| Arm      | Actions | Tool calls | Source ops | Elapsed (s) | Observed input | Observed output | Observed total |
| -------- | ------: | ---------: | ---------: | ----------: | -------------: | --------------: | -------------: |
| RAi      |       9 |         17 |          8 |     596.328 |        652,964 |           7,644 |        660,608 |
| Ordinary |       2 |          4 |          4 |     110.087 |         46,886 |           4,116 |         51,002 |

All 11 dispatches had visible usage receipts. The RAi log recorded one scheduled capacity
delay of about 327 seconds. The ordinary log recorded none. Actual wait and hidden provider
work remain unknown. RAi used about 13 times the observed tokens in this pair. The
projection reduced the summed RAi prior-trace prefixes from 1,616,567 to 937,051 bytes.
The ordinary prefixes stayed at 23,123 bytes. The counts cover packaging bytes and exclude
the unchanged setup and catalog. They cannot estimate a native token or cost saving.

The mechanical audit matched the retained source-window receipt to the exact work, hash,
offsets and text and then to the preview. RAi made five explicit reads and one search,
one receipt promotion and one cited inspection. There were zero same-unit rereads and
zero identical retrieval requests. Ordinary made three reads and one search. Both arms
passed quote, placement-anchor, scope and bibliography-key checks. RAi recorded 2/2 selected
paragraphs, one preview, six unresolved findings and zero actual decisions. An operator
fixture accepted the preview only for the export check. Both actual proposal files compiled
through XeLaTeX, BibTeX and two further XeLaTeX passes without changing the proposed edits.
This verifies mechanics and leaves real researcher acceptance unproven.

## First native attempt and engineering verification

One native ChatGPT `6.2 High` staging attempt on `d3c522d` saved partial guidance from the
public software example. Its cached 15-tool client schema lacked the selection input and
cited-source wrappers. Four calls sent array values to the string `searchTerms` input and
failed validation. Later valid calls returned inspected text. The generic missing-credit
preview was blocked on that build, leaving zero previews and zero accepted exports. The
first visible report and saved guidance are retained. Raw provider response bytes, token counts
and cost are unavailable. At that point, native delivery with the 20-tool profile was unproven.

The first staging rollout attempt for `197d419` failed while `d3c522d` remained healthy. The
deployment failure cause had not been established from that attempt. A separately retained retry
then deployed `197d419` successfully. Readiness and the public 20-tool runtime catalog passed;
that did not establish the native client's effective catalog. One native refresh still returned
HTTP 415. Sanitized server diagnostics classified its media type as octet-stream; the request
body format remained unknown.

The clean `197d419` engineering check recorded 2,455 distinct tests passed across
observations. The single full `pnpm verify` exited 1 on an unchanged Windows startup
test with `spawnSync ETIMEDOUT`. All three startup tests passed on the unchanged standalone
run. PostgreSQL, Python, offline evaluations, app and container builds, container smoke and
legacy rehearsal passed separately. There was no successful aggregate run at this commit.

The separate transport candidate `1dd3876` admits only bounded, valid UTF-8 JSON messages
matching the installed MCP SDK's public discovery/control schemas when sent as octet-stream.
It preserves JSON-only private tool calls, authentication and the previous catalogs. All 32
focused checks passed. Its full verification exited 1 after an unchanged legacy provider timing
assertion failed; that file passed unchanged in isolation. All remaining stages passed, yielding
2,456 distinct tests with current passing observations, plus builds and rehearsals. The existing
connection was recovered through normal sign-in and the stable owner matched, without new
permissions. Independent AI development review found no blocking issue and passed the actual
HTTP discovery file's three tests. This was not a GitHub code-owner approval.

### Native delivery on the transport repair

The existing staging service deployed exact `1dd3876348ec1e77a63e8a0e36cfa4986593b9e1`
from a tracked-only 793-file archive. There were no configuration, account or resource changes.
Readiness passed. JSON and octet discovery returned identical 20-tool catalogs, while octet
private calls returned 415. One native refresh at 17:04:01 UTC on December 3 succeeded: the
actual ChatGPT app detail displayed ten read and ten write tools, the section input and all
five cited-source wrappers.

A fresh native conversation used the portal-generated request for the original `draft.tex`
lines 8–11 and the visible `6.2 High` setting. This was another exposed engineering task,
separate from both subscription comparisons. The first substantive report was retained as
unnormalized rendered assistant DOM text, 4,646 UTF-8 bytes. The Copy control reported success
but the browser clipboard still held the earlier prompt; no provider/raw Markdown capture is
claimed. The native UI displayed **Worked for 2m 45s**. This is not researcher task time;
native tokens, provider attempts and cost remain unknown.

The canonical report recorded 2/2 selected paragraphs, zero unassessed/unavailable selected
paragraphs, and two outside scope. It contained five findings, two inspected evidence records
and one supported citation preview. The Pysewer passage supported the existence of an
open-source approach; it did not settle the adjacent negative capability claim. Five existing
citation occurrences had unavailable evidence. Attempts to record semantic judgments without
inspected text were refused, and the references were preserved. The supplied snapshot's
metadata remained explicitly qualified as replay without independent identity attestation.

The scripted signed-in browser operator accepted the supported addition and rejected the
insufficient source for the adjacent clause. One citation was accepted, one source suggestion
was rejected, and **four findings remained unresolved**. Actual active and saved-route ZIP downloads were byte-identical.
Their two files matched the accepted preview and guidance JSON: one citation insertion at
original UTF-16 offset 1676, a matching BibTeX entry, the original bibliography prefix and all
other TeX bytes preserved. These freshly downloaded files passed XeLaTeX, BibTeX and two further
XeLaTeX passes without repairs. The saved download was exercised while the process was still
running; this run did not restart staging or prove native post-restart delivery.

Two usability frictions were retained for a separate follow-up: an evidence panel collapsed
while background report data changed, and expired-session navigation returned to the project
list before a second project selection succeeded. Neither was repaired during the first native
attempt. No additional model prompt or critic pass was sent.

The [one-researcher pilot kit](researcher-section-pilot/README.md) is available. Actual
enrollment, consent, source preparation and condition freezing remain pending. Feedback,
accept/edit/reject outcomes and author time remain null in the pilot record. The comparisons
used no project-paid inference. Subscription costs and prior shared spend remain unknown.

## Local evidence receipts

The `codex/researcher-citation-workflow` worktree holds
`.tools/researcher-source-comparison-v01/` and `.tools/owned-source-live-development/native-d3-first/`.
The `codex/researcher-attribution-preview` worktree holds
`.tools/researcher-source-repair-v02/` and `.tools/attribution-preview/`.
The assigned worktree also holds `.tools/owned-source-live-development/native-compat-1dd/`:
`first-visible-report.txt`, guidance JSON before/after decisions, the two actual ZIP downloads,
`proposed/draft.tex`, `proposed/references.bib`, `proposed/draft.pdf`, `mechanical-audit.json`,
`compile-receipt.json` and `task.json`. The separate discovery worktree holds the exact transport
verification receipt. Staging source/approval/deployment receipts are under the private
`rai-staging-rollouts/20261203-1dd3876/` directory.
These are local receipts. Reviewer and judge records remain outside the repository.

| Directory                          | Receipt                      | SHA-256                                                            |
| ---------------------------------- | ---------------------------- | ------------------------------------------------------------------ |
| `researcher-source-comparison-v01` | `freeze.json`                | `d2d47cb9a47f389f321f32194f580f2811e1784d7b0a3d043a7920637dad3c13` |
| `researcher-source-comparison-v01` | `resource-audit.json`        | `83e58827b8df568be11cb7ad2af1650e869de18c56d163b8e8599f7b5ab2f706` |
| `researcher-source-repair-v02`     | `freeze.json`                | `8d4dbbe9c96505d1a0e53602b9b794941f244bd8d4c1ae124d25bee82ddfb9af` |
| `researcher-source-repair-v02`     | `resource-audit.json`        | `10837da4a9b6d060aaa144c8c161f12201c9fec8c732bd63e04a30cb9c54d604` |
| `researcher-source-repair-v02`     | `mechanical-audit.json`      | `6ec966a7cd169aa816a6b279ee542d202ac0a479595665e8b1d4477490a4da68` |
| `researcher-source-repair-v02`     | `compile-receipts.json`      | `fbcc3a77742dd0e135d0e9645075b3732596d59defee8f477127631ff7d945e4` |
| `attribution-preview`              | `verification-summary.json`  | `ef71470327c399b75b9f5d0bea5cfa84bad905380061bc0f22de73ee5c151d83` |
| `native-d3-first`                  | `first-report.txt`           | `5ea2caa3da5306fdb9318efd1c443cb8a6cbd8f47af9b98780a2c6100b20cc9d` |
| `native-d3-first`                  | `portal-guidance.json`       | `f6ced79c86deb1126ec60c37928194c4d81b702abe58c8a612a76dc9abd119c7` |
| `native-compat-1dd`                | `first-visible-report.txt`   | `83a245182c4de3ac76742137c0ffee26c117cec90cef4b2e2dc1dcbf8c0a77fa` |
| `native-compat-1dd`                | `accepted-source-active.zip` | `19274c824c3dd8c207b54e49b312dc01c6f7a93bb16d90ec93b5deb87a2e7bcb` |
| `native-compat-1dd`                | `accepted-source-saved.zip`  | `19274c824c3dd8c207b54e49b312dc01c6f7a93bb16d90ec93b5deb87a2e7bcb` |
| `native-compat-1dd`                | `mechanical-audit.json`      | `5bd04740025985ade2cdf9a3ae31729f75cc579171c20e5cb26da057ea2059d0` |
| `native-compat-1dd`                | `compile-receipt.json`       | `0985c942c98185237b613d8876d65eaeb588f217e031d07e45f7c95dc56076e3` |

Each comparison's `judges/{one,two}/first-judgment.json` retains its two provisional
judgments. Per-arm traces and exact first-response files remain in `runs/`. The CLI
event stream captures decoded text. In the repair pair, `runs/F01-{rai,ordinary}/mechanical-audit/`
contains the proposed files and script-produced ZIPs. The RAi fixture ZIP SHA-256 is
`19274c824c3dd8c207b54e49b312dc01c6f7a93bb16d90ec93b5deb87a2e7bcb`
and the ordinary proposal ZIP SHA-256 is
`0a64155e9150277572acc6eb1713afacc7642ce6e45f46a83bb54a95b4fedee4`.
