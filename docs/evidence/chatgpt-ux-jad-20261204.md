# Issue #201 UI verification receipt

The original executable SHA below anchors the full verification and baseline accessibility matrix. The F6 follow-up section pins separate focused checks and measurements to its own executable SHA. Screenshots use local synthetic fixtures.

- **Branch** ux/jad-native-interface
- **Executable SHA** `afb44a4fb0a8c4d70c14e066160bf1ce52f48757`
- **Plan baseline** `248d1e8af9fd2ad6237be196c6adf83367719d62`
- **Prototype PR base** `015325da55232452f050a795ef81b1d81f591a2e`

## Environment

- **os** Windows NT 10.0.26300
- **node** 24.22.2
- **pnpm** 10.32.1
- **browser** Chrome 158.0.8127.107 headless, DevTools Protocol
- **docker** Docker Desktop, client and server 29.2.0
- **viewport** 844px height, device scale 1, hidden preview scrollbars; reflow at 640px and 320px represents 200% and 400% of a 1280px reference
- **spacing** line-height 1.5, letter-spacing 0.12em, word-spacing 0.16em
- **date** 2026-12-04

## Commits through the fully verified baseline

| SHA                                        | Subject                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| `ce2c9e8eb7684c4f5a191c59c7b2f013207117f5` | Show unavailable corrections clearly and refuse no-op acceptance         |
| `0cc6542c2745790d8df213df0239bfb6a2f4d41b` | Keep native manuscript review moving beyond saved batches                |
| `1f29c7eff0a03539b8bd83f8ffb04811240ee5b1` | End completed native review navigation after rendering                   |
| `015325da55232452f050a795ef81b1d81f591a2e` | Fix native exact-source lookup and version-aware cache reuse             |
| `e655026be987c85ebf1a27e40c6c1b6969ef5194` | Clarify manuscript intake and review outputs                             |
| `fa3f47aa2436894c4aa9e7bd338c53324a4b68b8` | Refine review report labels and intake copy                              |
| `28930351203d4aa5ad7d7de4b5f87fdee8f3f1fc` | Separate review inspection, decisions, and output status                 |
| `e094be53edc07b983e6fefaeb85f150fcc62431a` | Bring finding decisions and edits within easier reach                    |
| `0b85b2bd2cc0640b47da53042f267ca270afcb49` | Put finding decisions after the evidence and edit                        |
| `4f7baeb9953edec3cdf5b8f7b44b3eb740eb83ab` | Merge the native prototype base and keep unavailable-correction handling |
| `dd7fbd55b50c90b750f324fef46a5532862aca73` | Put portal findings before supporting-paper preparation                  |
| `9653ce0a16422b50ee8d8c584e22aa730276305a` | Show and reconcile decision save status in the review panel              |
| `c239730a798cac35993260c34398b7d3f656b5ff` | Surface saved ChatGPT reviews and explicit resume handoffs               |
| `2680ad92afcd68f3d790705e6a2a788a700ba0db` | Improve review control and progress contrast                             |
| `f73a6988e2cb9541ebcc6101b8afd336b2b65d58` | Identify sources in evidence link text                                   |
| `afb44a4fb0a8c4d70c14e066160bf1ce52f48757` | Give manuscript upload a 44 pixel target                                 |

## Acceptance

- **passed** 15
- **failed** 0
- **blocked** 11
- **not in Jad's scope** 10

| Case  | Result             | Requirement                                                                                                                                                                                                                                                                                                | Plan method                                                                  | Method used                                                               | First result                                                                                                                                                                                                                        | Retry or gap                                                                                                                                                                                                                                                |
| ----- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1-A1 | blocked            | Fresh researcher with an ordinary source ZIP: Can reach the review panel without CLI commands, developer bundles or manually supplied internal IDs; any assistance is recorded.                                                                                                                            | Native fresh-account walkthrough.                                            | Fresh-account native flow                                                 | No fresh researcher account walkthrough was run.                                                                                                                                                                                    | Chrome intake showed a primary upload and separate resume, saved-file and GitHub actions.                                                                                                                                                                   |
| F1-A2 | blocked            | Portal signed in but connector expired: The UI distinguishes the sessions, gives the correct reconnect action, and resumes the same saved review after reconnect without replaying Accept.                                                                                                                 | Native reconnect exercise.                                                   | Chrome HTTP/bridge fixtures and client authority tests                    | Native expiry sent focus to Refresh, kept the same review reference and disabled decisions. Portal HTTP 401 asked the user to sign in to the website.                                                                               | Explicit refresh and no replay/import are covered locally. Live reconnect and old conversation refresh still require the native host.                                                                                                                       |
| F1-A3 | blocked            | Host has no native file picker helper: An ordinary attachment/reselection route is shown; no nonexistent picker, import or successful save is claimed.                                                                                                                                                     | Existing bridge/client behavior tests and host walkthrough.                  | Chrome no-helper fixture and client tests                                 | No-picker configuration showed “Attach a manuscript PDF or LaTeX/BibTeX source ZIP to your message.” No picker, import or save action was available.                                                                                | Browser presentation passed. Native attachment/reselection requires a host walkthrough.                                                                                                                                                                     |
| F1-A4 | not in Jad's scope | Two different account identities: No foreign review/source is displayed and no account is silently relinked.                                                                                                                                                                                               | Authorization negative test.                                                 | Authorization regression ownership                                        | Cross-account linking and private-resource isolation are service and integration checks.                                                                                                                                            | Portal foreign-project negative checks ran in the focused e2e suite.                                                                                                                                                                                        |
| F2-A1 | passed             | Researcher sees the intake before choosing a PDF: Before upload the screen correctly names HTML recommendations, original-PDF preservation and native save/resume location. Actual researcher prediction/comprehension is a separate X2 follow-up.                                                         | Rendered copy/format inspection now; participant comprehension under X2.     | Rendered Chrome intake and presentation tests                             | Pre-upload copy named HTML page-anchored recommendations, original PDF preservation and the location of the native review and decisions.                                                                                            | None.                                                                                                                                                                                                                                                       |
| F2-A2 | not in Jad's scope | One accepted, one rejected and one unresolved source proposal: Full ZIP preserves original assets and changes only accepted edits; changed-files ZIP contains only changed source copies; report labels all three decisions correctly.                                                                     | Artifact byte/diff and compiler/report checks.                               | Artifact packaging and compiler verification                              | Accepted-only source packaging, artifact bytes and compiler verification belong to the export workstream.                                                                                                                           | None.                                                                                                                                                                                                                                                       |
| F2-A3 | passed             | Portal and native surfaces for the same PDF project: Descriptions accurately identify which saved store each screen can read, with no promise of a synchronized decision editor.                                                                                                                           | Cross-surface manual review.                                                 | Rendered Chrome copy and cross-surface unit tests                         | Legacy source reviews and native PDF decisions were described as separate paths. The portal listed summary metadata through the fixture and offered a ChatGPT handoff.                                                              | None.                                                                                                                                                                                                                                                       |
| F3-A1 | passed             | 390px card within a desktop viewport wider than 1000px: Manuscript/evidence and before/after comparisons stack into a readable single column. The deployed two ~138px column defect is absent.                                                                                                             | Actual browser DOM measurements and screenshot.                              | Chrome DOM and screenshots                                                | The 390px card in a 1400px viewport stacked manuscript/evidence and before/after. The document remained 1400px wide and the card remained 390px.                                                                                    | None.                                                                                                                                                                                                                                                       |
| F3-A2 | passed             | 320px reflow and 200%/400% zoom cases: No horizontal scrolling or clipped prose/actions, except content with a legitimate two-dimensional requirement; all functions remain reachable.                                                                                                                     | Browser and accessibility walkthrough.                                       | Chrome actual viewport and equivalent zoom reflow                         | All width/theme/mode cases matched viewport scroll width. At 640px and 320px zoom-equivalent reflow, with and without text spacing, the controls and text stayed inside the component.                                              | The long-title, URL and citation-command fixture wrapped at 320px. The first version of the fixture exceeded the schema’s 200-character source-link label bound and was shortened to a valid synthetic value.                                               |
| F3-A3 | blocked            | Native expanded view with composer and keyboard focus: Focused controls and exact text remain visible, no interactive action is covered, and theme/safe-area changes do not reset a decision.                                                                                                              | Native host walkthrough.                                                     | Chrome simulated composer and client host-environment test                | In the simulated expanded card the sampled keyboard path cleared the composer in light and dark. No live expanded host, keyboard or old-card/cache verification was run.                                                            | None.                                                                                                                                                                                                                                                       |
| F4-A1 | blocked            | One Accept, one Reject and one Unresolved; close/reopen and server restart: The same saved review has the exact three decisions and current version; an unconfirmed save is never reported as successful.                                                                                                  | Real PostgreSQL integration plus native actual-account exercise.             | Chrome and client tests                                                   | Unconfirmed writes kept the previous decision, read once and reported Saved only after confirmation. The definite failure in Chrome offered a same-key Try again.                                                                   | Database restart and the native account round trip are separate.                                                                                                                                                                                            |
| F4-A2 | blocked            | Expired capability, reconnect and an old conversation card: Refresh/reopen obtains current state and fresh authority; neither a duplicate acceptance nor a new review is created.                                                                                                                          | Bridge/authority tests and native walkthrough.                               | Chrome native expiry simulation and client tests                          | Expiry kept the original handle, disabled decisions and focused Refresh. A live ChatGPT reconnection and refresh of an old card were unavailable.                                                                                   | None.                                                                                                                                                                                                                                                       |
| F4-A3 | not in Jad's scope | Supporting PDF replaced/removed/restored byte-identically: Old decisions and both active/saved downloads remain stale; history is retained and no old accepted patch is resurrected.                                                                                                                       | Store/authorization integration tests.                                       | Supporting-papers PostgreSQL integration; authority ownership             | The existing replace/remove/restore regression runs read-only. Owner/source-generation fencing and stale artifact bytes belong to the authority workstream.                                                                         | None.                                                                                                                                                                                                                                                       |
| F4-A4 | blocked            | Native delivery fails; user explicitly selects Direct download: Actual file bytes arrive and match the receipt; cancellation is respected and fallback use is recorded.                                                                                                                                    | Native download plus on-disk artifact verification.                          | Download UI tests and Chrome tab order                                    | The browser reached the available HTML download. Actual native delivery failure, direct download bytes and cancellation require the live host.                                                                                      | None.                                                                                                                                                                                                                                                       |
| F4-A5 | not in Jad's scope | Accepted TeX ZIP and PDF-mode report: Four first compiler commands pass unchanged for declared TeX fixtures; PDF HTML report has page anchors and decisions while original PDF hash is unchanged.                                                                                                          | Actual artifact compile and HTML report check.                               | Compiler and report verification                                          | TeX compiler and artifact output checks belong to the artifact/export workstream.                                                                                                                                                   | None.                                                                                                                                                                                                                                                       |
| F5-A1 | passed             | Project already has usable evidence and findings: The user reaches current status and the first finding before the source-management form; can open source management in one labelled action.                                                                                                              | Actual portal screen/keyboard walkthrough.                                   | Chrome portal fixtures at 390px and 1120px                                | Status and Citation findings preceded the supporting-paper form. Enter on Manage supporting papers opened the disclosure and focused its heading.                                                                                   | None.                                                                                                                                                                                                                                                       |
| F5-A2 | passed             | Existing bibliography match versus a new paper: Existing match avoids redundant typing; new metadata remains explicit and validated; identity is labelled supplied rather than verified.                                                                                                                   | Supporting-paper API test plus UI walkthrough.                               | Chrome form and unit/integration tests                                    | The sole bibliography option remained unselected, with required identity selection and explicit Enter paper details. Supply and extraction status were labelled separately.                                                         | None.                                                                                                                                                                                                                                                       |
| F5-A3 | passed             | Scanned, encrypted or over-limit PDF and Replace/Remove: The user sees the exact available text/limits and a workable recovery; old decisions/exports become stale whenever source generation changes.                                                                                                     | Supporting-paper and ownership integration tests.                            | Portal behavior tests and supporting-papers PostgreSQL integration        | The portal displayed searchability and size limits, required deliberate identity selection and kept failed form inputs. Integration covered invalidation across replace/remove/restore.                                             | None.                                                                                                                                                                                                                                                       |
| F6-A1 | passed             | Short baseline finding at 390x844: The short-fixture decision row is <=1250px from component start, meaningful limits remain visible, and the edit is reachable in one keyboard activation. An unmet target stays open until an explicitly reviewed alternative is tested; a written excuse is not a pass. | Real DOM measurement and screenshot.                                         | Chrome DOM offsets, screenshots and keyboard jump on the F6 follow-up SHA | The 2254px baseline missed 1250px. The 1133px attempt moved decisions ahead of evidence and was reverted.                                                                                                                           | The reviewed evidence-first layout measured 1597px in the historical rerun and 1578px before the follow-up. The final row is 1205px at 390×844 with quote, locator, limits and edit above it. Enter on Jump focuses Proposed edit, then Tab reaches Accept. |
| F6-A2 | passed             | Long explanation, JATS/XML source or abstract-only evidence: Full exact text remains unchanged and accessible; critical support limits are visible before accepting; unsafe acceptance is still disabled.                                                                                                  | Client behavior test plus manual evidence comparison.                        | Client behavior tests and Chrome exact-evidence inspection                | Exact quoted and JATS/XML text remained available as text, with source limitations before any decision and unavailable acceptance disabled.                                                                                         | None.                                                                                                                                                                                                                                                       |
| F6-A3 | passed             | Polling update and decision failure while reading: Selected finding and disclosures stay stable; focus does not jump away; failure leaves the previous decision unchanged and offers an explicit retry.                                                                                                    | Existing client failure/focus tests.                                         | Chrome polling and failure simulation and client tests                    | One decision moved focus to Undo. A snapshot refresh retained the open disclosure, focus and scroll. The failed write kept the decision and focused Try again, which reused the attempt key.                                        | None.                                                                                                                                                                                                                                                       |
| F6-A4 | not in Jad's scope | Target researchers inspect supported and unsupported examples: No increase in unsupported acceptance or source/decision misunderstanding; time and effort are recorded rather than inferred from shorter cards.                                                                                            | Formative user task.                                                         | Physical participant study                                                | No target researchers performed decision or evidence comprehension tasks.                                                                                                                                                           | None.                                                                                                                                                                                                                                                       |
| F7-A1 | passed             | Many projects or repeated titles: Selecting a project brings its detail/next action into view and focus; duplicate titles remain distinguishable by current draft and saved time without exposing technical IDs as the user's task.                                                                        | Portal browser/keyboard test.                                                | Chrome portal fixtures, unit duplicate-title test                         | The project heading received focus above import and the list. Current draft filenames and Last changed timestamps distinguished matching names.                                                                                     | None.                                                                                                                                                                                                                                                       |
| F7-A2 | blocked            | Fresh chat with a saved native review: A bounded list can find the owned review; choosing Resume returns the same handle/version/decisions and creates no new review row.                                                                                                                                  | MCP/HTTP and real PostgreSQL integration.                                    | Portal fixture unit/Chrome and native resume unit                         | Current and stale summaries, pagination, 401, 404, 409 and 503 rendered. Resume requested internal listing and reopening; the fixture carries no authority to resume a real saved review.                                           | The API, MCP discovery, and same-handle PostgreSQL exercise require Amir’s integration.                                                                                                                                                                     |
| F7-A3 | not in Jad's scope | Multiple pages of saved summaries and another user's cursor/project: Stable-page traversal has no duplicates/omissions; interleaved writes yield an explicit list-changed refresh rather than an apparent complete list. No private text/capability/ticket or foreign-owner data is exposed.               | Unit and authorization integration tests.                                    | Fixture pagination and backend ownership                                  | The portal forwarded the cursor, restarted after 409 and suppressed duplicates from fixtures. Isolation and concurrent listing semantics belong to the list API.                                                                    | None.                                                                                                                                                                                                                                                       |
| F7-A4 | not in Jad's scope | Saved review after process restart, source change or project deletion: Current records resume intact; changed/deleted sources cannot yield current editable/exportable suggestions; legacy records stay readable through their original path.                                                              | Store/restart/source-fence integration.                                      | Store/restart/source-fence ownership                                      | The stale UI treated records as history. Process restart, deletion and stale export depend on store and API verification.                                                                                                           | None.                                                                                                                                                                                                                                                       |
| F7-A5 | blocked            | Old resource/client and existing project APIs: Existing panel schema, model-independent approval boundary and legacy endpoints keep their contracts. New summary namespace and discovery entries are versioned/documented.                                                                                 | Contract/resource/authority regression.                                      | Focused bridge, workflow, e2e and fixture tests                           | Existing panel actions and legacy portal endpoints passed focused tests. New MCP discovery, composed server and final resource/cache pin remain unverified.                                                                         | None.                                                                                                                                                                                                                                                       |
| F8-A1 | passed             | 100% assessed with 3 pending findings: Primary status plainly shows that three decisions remain; no final completion/verification claim appears.                                                                                                                                                           | State-based presenter behavior test now; participant comprehension under X2. | Progress presenter test and Chrome status                                 | At 100% inspected, the pending decision count remained prominent, with an available-text scope note in the partial fixture.                                                                                                         | None.                                                                                                                                                                                                                                                       |
| F8-A2 | passed             | All decisions resolved but unsaved/stale/partial input: Status still exposes unsaved or source limits; stale export remains blocked by the service; unresolved decisions are not relabelled as accepted.                                                                                                   | Presenter + authority regression.                                            | Presenter matrix and client stale authority regression                    | Unresolved counts stayed distinct from accepted. Unsaved, stale and partial conditions remained visible and stale decision/export actions were disabled.                                                                            | None.                                                                                                                                                                                                                                                       |
| F8-A3 | passed             | Incomplete sweep, zero findings or an accepted report-only PDF recommendation: Counts and output labels remain accurate for each case and cannot imply an edited PDF or complete literature coverage.                                                                                                      | Behavior matrix and rendered UI review.                                      | Progress presenter and native client behavior tests                       | Zero findings, a running sweep, partial scope and report-only PDFs used distinct wording. Source ZIP readiness still followed the server export fields.                                                                             | None.                                                                                                                                                                                                                                                       |
| X1-A1 | blocked            | Keyboard/screen-reader walkthrough of all critical tasks: Each critical action has a usable name, role, visible focus and understandable status; no critical accessibility blocker remains in the declared environment.                                                                                    | Manual assistive-technology walkthrough.                                     | Actual Chrome keyboard and accessibility-tree walkthrough                 | Tab order, names, pressed/expanded state, visible focus, single polite announcements, retry and download reachability were checked in Chrome.                                                                                       | No real screen reader or actual live host was used.                                                                                                                                                                                                         |
| X1-A2 | passed             | Theme, zoom, reflow and contrast matrix: All scoped criteria pass or remaining failures are named and block the applicable release claim; sampled contrast alone is not called full WCAG conformance.                                                                                                      | Manual/measurement matrix.                                                   | Chrome responsive, computed contrast and forced-colors measurements       | The first pass found 1.07:1 selected filter, 1.09:1 progress track and 1.28:1 enabled outline contrast in light, 1.09:1 progress track and 1.60:1 enabled outline contrast in dark, a generic source link and a 41px upload target. | Retest after fixes used fallback and simulated host tokens, forced colors and reduced motion. Scoped local browser results pass. Live host colors and full WCAG conformance remain unverified.                                                              |
| X1-A3 | blocked            | Final integrated SHA: Focused meaningful checks and full required verification/CI pass with no hidden skipped category.                                                                                                                                                                                    | Exact-SHA validation.                                                        | Full pnpm verify on the executable SHA; PR-base comparison                | The first full check stopped in pnpm test at the spend-ledger concurrency test; the PR-base focused reproduction also failed.                                                                                                       | Local pnpm verify passed at the exact implementation SHA. The composed release SHA and required CI are still pending.                                                                                                                                       |
| X2-A1 | not in Jad's scope | Completed physical-human pilot: Raw first-attempt task outcomes, assistance, satisfaction responses and actual delivered artifacts exist, with consented source privacy and explicit limits.                                                                                                               | Researcher observation and records.                                          | Physical participant study                                                | No participant task or survey evidence was collected.                                                                                                                                                                               | None.                                                                                                                                                                                                                                                       |
| X2-A2 | not in Jad's scope | Matched ordinary ChatGPT comparison: Original outputs and effort accounting exist for both arms, quality is assessed against predeclared criteria, and limitations/order effects are reported.                                                                                                             | Independent semantic evaluation.                                             | Matched comparison study                                                  | No physical-human matched comparison or semantic study was run.                                                                                                                                                                     | None.                                                                                                                                                                                                                                                       |
| X2-A3 | not in Jad's scope | Updated grade and release claim: Every changed grade cites new evidence; failed gates stay open and no subjective survey score is fabricated.                                                                                                                                                              | Evidence review and regrade.                                                 | Research evidence review                                                  | No comparative regrade or researcher outcomes were inferred from engineering measurements.                                                                                                                                          | None.                                                                                                                                                                                                                                                       |

## Focused checks

| Command or suite                                            | Result                                        |
| ----------------------------------------------------------- | --------------------------------------------- |
| pnpm format                                                 | Passed; no owned or unowned formatting churn. |
| pnpm build:chatgpt-ui                                       | Passed; built static RAi ChatGPT UI.          |
| node scripts/preview-chatgpt-review.mjs                     | Passed; four controlled previews regenerated. |
| Focused Vitest unit                                         | 203 passed, 0 failed across nine files.       |
| Focused Vitest e2e                                          | 23 passed, 0 failed across three files.       |
| Focused Vitest integration (supporting papers, HTTP and DB) | 3 passed, 0 failed across two files.          |

## Required verification

- **verify** Passed (exit 0).
- **firstFailure** None.
- **firstAttempt** 2680ad9 — 1 failed \| 199 passed (200) files; 1 failed \| 2871 passed (2872); FAIL \|unit\| tests/unit/reference-check/openrouter.test.ts > persistent project spend ledger > coordinates competing instances without exceeding the shared cap.
- **intermediateAttempt** f73a698 — 200 passed (200) files; 2872 passed (2872).
- **tests** 200 passed (200) files; 2872 passed (2872)
- **baseFocused** 1 failed (1) files; 1 failed \| 22 passed (23)
- **baseFirstFailure** FAIL \|unit\| tests/unit/reference-check/openrouter.test.ts > persistent project spend ledger > coordinates competing instances without exceeding the shared cap
- **baseFull** 199 passed (199) files; 2810 passed (2810)
- **baseFullFirstFailure** None.
- **baseComparison** The focused PR-base test reproduced SPEND_LEDGER_UNAVAILABLE at src/models/project-spend.ts:199 and ENOTEMPTY during temporary-directory cleanup. The first branch full test also failed at those errors. The full archived attempt lacked Git metadata and was replaced with the detached worktree comparison.

| Stage                    | Result | Details                                                                                                                                               |
| ------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| typecheck                | Passed | Server and UI TypeScript programs.                                                                                                                    |
| lint                     | Passed | Repository ESLint.                                                                                                                                    |
| format:check             | Passed | Prettier checked repository source and docs.                                                                                                          |
| test                     | Passed | 200 passed (200) files; 2872 passed (2872)                                                                                                            |
| test:integration         | Passed | 14 passed (14) files; 109 passed (109)                                                                                                                |
| test:study               | Passed | Ran 28 tests                                                                                                                                          |
| eval:smoke               | Passed | 10 synthetic citation-workflow checks. Three scripted completions, zero network requests.                                                             |
| eval:review:offline-pair | Passed | Six synthetic calls in each condition. Zero network calls and credential lookups.                                                                     |
| legacy:eval:smoke        | Passed | Synthetic parity fixture, accuracy 1.0 on four samples.                                                                                               |
| build                    | Passed | TypeScript production build and static ChatGPT UI bundle.                                                                                             |
| container:build          | Passed | Runtime image tagged rai-citation-review:local.                                                                                                       |
| container:smoke          | Passed | Docker citation runtime synthetic rehearsal. Eight tools, report opened, no published ports or forwarded private environment, two containers cleaned. |
| legacy:demo:rehearsal    | Passed | Legacy isolated workflow rehearsal.                                                                                                                   |

## Historical and current measurements

| Measurement                      | Baseline px | Rejected px | Prior px | Final px | Goal px | Notes                                                                                                                                                                                                       |
| -------------------------------- | ----------- | ----------- | -------- | -------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F6 decision row at 390×844       | 2254        | 1133        | 1578     | 1205     | 1250    | Reported baseline 2254px. Chrome rerun 2259px. The earlier reviewed result was 1592px (1597px on rerun). The new inline preview, provenance disclosure and narrow spacing preserve informed decision order. |
| F6 decision row at 1120×844      | 1607        | —           | 1187     | 1059     | —       | Earlier reviewed result 1213px. The follow-up compacted the comparison and evidence provenance.                                                                                                             |
| F5 Citation findings at 390px    | 3004        | —           | 1060     | 1060     | —       | From main. Before/after controlled portal fixtures remeasured.                                                                                                                                              |
| F5 Citation findings at 1120px   | 1996        | —           | 706      | 706      | —       | From main. Before/after controlled portal fixtures remeasured.                                                                                                                                              |
| F8 Review status height at 390px | 291         | —           | 162      | 162      | —       | Decisions, text inspected, progress bar and save status visible. Output details and decision counts in a disclosure.                                                                                        |

## Responsive matrix on the fully verified baseline

All offsets are CSS pixels from the native component top. Columns report manuscript/evidence and before/after track widths. Reachability includes keyboard traversal for the standard width matrix and horizontal control geometry in zoom-equivalent variants.

| Theme | Mode                          | Card | Viewport | Doc scroll | Card scroll | Reachable | Tab stops | Decision | First action | Edit | Evidence | Status height | Card height | Columns                   | Screenshot                       |
| ----- | ----------------------------- | ---- | -------- | ---------- | ----------- | --------- | --------- | -------- | ------------ | ---- | -------- | ------------- | ----------- | ------------------------- | -------------------------------- |
| light | inline                        | 320  | 320      | 320        | 320         | true      | 22        | 1688     | 1688         | 1389 | 918      | 162           | 2431        | 268px / 258px             | light-inline-320-viewport.png    |
| light | inline                        | 360  | 360      | 360        | 360         | true      | 22        | 1621     | 1621         | 1345 | 894      | 162           | 2364        | 308px / 298px             | light-inline-360-viewport.png    |
| light | inline                        | 390  | 390      | 390        | 390         | true      | 22        | 1578     | 1578         | 1302 | 875      | 162           | 2321        | 338px / 328px             | light-inline-390-viewport.png    |
| light | inline                        | 768  | 768      | 768        | 768         | true      | 22        | 1288     | 1288         | 1123 | 655      | 128           | 1999        | 327px 327px / 333px 333px | light-inline-768-viewport.png    |
| light | inline                        | 1120 | 1120     | 1120       | 1120        | true      | 22        | 1187     | 1187         | 1045 | 655      | 128           | 1898        | 503px 503px / 509px 509px | light-inline-1120-viewport.png   |
| light | inline                        | 390  | 1400     | 1400       | 390         | true      | 22        | 1578     | 1578         | 1302 | 875      | 162           | 2321        | 338px / 328px             | light-inline-390-embedded.png    |
| light | expanded                      | 320  | 320      | 320        | 320         | true      | 22        | 1688     | 1688         | 1389 | 918      | 162           | 2629        | 268px / 258px             | light-expanded-320-viewport.png  |
| light | expanded                      | 360  | 360      | 360        | 360         | true      | 22        | 1621     | 1621         | 1345 | 894      | 162           | 2562        | 308px / 298px             | light-expanded-360-viewport.png  |
| light | expanded                      | 390  | 390      | 390        | 390         | true      | 22        | 1578     | 1578         | 1302 | 875      | 162           | 2519        | 338px / 328px             | light-expanded-390-viewport.png  |
| light | expanded                      | 768  | 768      | 768        | 768         | true      | 22        | 1288     | 1288         | 1123 | 655      | 128           | 2193        | 327px 327px / 333px 333px | light-expanded-768-viewport.png  |
| light | expanded                      | 1120 | 1120     | 1120       | 1120        | true      | 22        | 1187     | 1187         | 1045 | 655      | 128           | 2092        | 503px 503px / 509px 509px | light-expanded-1120-viewport.png |
| light | expanded                      | 390  | 1400     | 1400       | 390         | true      | 22        | 1578     | 1578         | 1302 | 875      | 162           | 2519        | 338px / 328px             | light-expanded-390-embedded.png  |
| dark  | inline                        | 320  | 320      | 320        | 320         | true      | 22        | 1688     | 1688         | 1389 | 918      | 162           | 2431        | 268px / 258px             | dark-inline-320-viewport.png     |
| dark  | inline                        | 360  | 360      | 360        | 360         | true      | 22        | 1621     | 1621         | 1345 | 894      | 162           | 2364        | 308px / 298px             | dark-inline-360-viewport.png     |
| dark  | inline                        | 390  | 390      | 390        | 390         | true      | 22        | 1578     | 1578         | 1302 | 875      | 162           | 2321        | 338px / 328px             | dark-inline-390-viewport.png     |
| dark  | inline                        | 768  | 768      | 768        | 768         | true      | 22        | 1288     | 1288         | 1123 | 655      | 128           | 1999        | 327px 327px / 333px 333px | dark-inline-768-viewport.png     |
| dark  | inline                        | 1120 | 1120     | 1120       | 1120        | true      | 22        | 1187     | 1187         | 1045 | 655      | 128           | 1898        | 503px 503px / 509px 509px | dark-inline-1120-viewport.png    |
| dark  | inline                        | 390  | 1400     | 1400       | 390         | true      | 22        | 1578     | 1578         | 1302 | 875      | 162           | 2321        | 338px / 328px             | dark-inline-390-embedded.png     |
| dark  | expanded                      | 320  | 320      | 320        | 320         | true      | 22        | 1688     | 1688         | 1389 | 918      | 162           | 2629        | 268px / 258px             | dark-expanded-320-viewport.png   |
| dark  | expanded                      | 360  | 360      | 360        | 360         | true      | 22        | 1621     | 1621         | 1345 | 894      | 162           | 2562        | 308px / 298px             | dark-expanded-360-viewport.png   |
| dark  | expanded                      | 390  | 390      | 390        | 390         | true      | 22        | 1578     | 1578         | 1302 | 875      | 162           | 2519        | 338px / 328px             | dark-expanded-390-viewport.png   |
| dark  | expanded                      | 768  | 768      | 768        | 768         | true      | 22        | 1288     | 1288         | 1123 | 655      | 128           | 2193        | 327px 327px / 333px 333px | dark-expanded-768-viewport.png   |
| dark  | expanded                      | 1120 | 1120     | 1120       | 1120        | true      | 22        | 1187     | 1187         | 1045 | 655      | 128           | 2092        | 503px 503px / 509px 509px | dark-expanded-1120-viewport.png  |
| dark  | expanded                      | 390  | 1400     | 1400       | 390         | true      | 22        | 1578     | 1578         | 1302 | 875      | 162           | 2519        | 338px / 328px             | dark-expanded-390-embedded.png   |
| light | 200% reflow                   | 640  | 640      | 640        | 640         | true      | —         | 1391     | 1391         | 1163 | 804      | 162           | 2097        | 582px / 572px             | light-200-default.png            |
| light | 200% reflow with text spacing | 640  | 640      | 640        | 640         | true      | —         | 1442     | 1442         | 1205 | 839      | 163           | 2144        | 582px / 572px             | light-200-spaced.png             |
| light | 400% reflow                   | 320  | 320      | 320        | 320         | true      | —         | 1688     | 1688         | 1389 | 918      | 162           | 2431        | 268px / 258px             | light-400-default.png            |
| light | 400% reflow with text spacing | 320  | 320      | 320        | 320         | true      | —         | 1755     | 1755         | 1455 | 969      | 210           | 2576        | 268px / 258px             | light-400-spaced.png             |
| dark  | 200% reflow                   | 640  | 640      | 640        | 640         | true      | —         | 1391     | 1391         | 1163 | 804      | 162           | 2097        | 582px / 572px             | dark-200-default.png             |
| dark  | 200% reflow with text spacing | 640  | 640      | 640        | 640         | true      | —         | 1442     | 1442         | 1205 | 839      | 163           | 2144        | 582px / 572px             | dark-200-spaced.png              |
| dark  | 400% reflow                   | 320  | 320      | 320        | 320         | true      | —         | 1688     | 1688         | 1389 | 918      | 162           | 2431        | 268px / 258px             | dark-400-default.png             |
| dark  | 400% reflow with text spacing | 320  | 320      | 320        | 320         | true      | —         | 1755     | 1755         | 1455 | 969      | 210           | 2576        | 268px / 258px             | dark-400-spaced.png              |

## Historical native reruns

| Commit  | Viewport | Preview border | Card | Decision | Edit | Evidence | Status height | Decision after edit and evidence |
| ------- | -------- | -------------- | ---- | -------- | ---- | -------- | ------------- | -------------------------------- |
| 2893035 | 390      | true           | 390  | 2260     | 1978 | 1214     | 291           | true                             |
| 2893035 | 390      | false          | 390  | 2259     | 1977 | 1213     | 291           | true                             |
| 2893035 | 1120     | true           | 1120 | 1608     | 1459 | 814      | 228           | true                             |
| 2893035 | 1120     | false          | 1120 | 1607     | 1458 | 813      | 228           | true                             |
| e094be5 | 390      | true           | 390  | 1134     | 1724 | 1399     | 291           | false                            |
| e094be5 | 390      | false          | 390  | 1133     | 1723 | 1398     | 291           | false                            |
| e094be5 | 1120     | true           | 1120 | 897      | 1153 | 762      | 228           | false                            |
| e094be5 | 1120     | false          | 1120 | 896      | 1152 | 761      | 228           | false                            |
| 0b85b2b | 390      | true           | 390  | 1598     | 1322 | 876      | 162           | true                             |
| 0b85b2b | 390      | false          | 390  | 1597     | 1321 | 875      | 162           | true                             |
| 0b85b2b | 1120     | true           | 1120 | 1214     | 1072 | 656      | 128           | true                             |
| 0b85b2b | 1120     | false          | 1120 | 1213     | 1071 | 655      | 128           | true                             |

## Exact evidence fixture

| Viewport | Selected finding | Exact passage | Markup present | Markup inert | Selected quotation                                       | Evidence limits | Decision follows | Accept disabled | Overflow |
| -------- | ---------------- | ------------- | -------------- | ------------ | -------------------------------------------------------- | --------------- | ---------------- | --------------- | -------- |
| 390      | true             | true          | true           | true         | This abstract does not report the manuscript experiment. | true            | true             | true            | 0        |
| 1120     | true             | true          | true           | true         | This abstract does not report the manuscript experiment. | true            | true             | true            | 0        |

## Long text

Measurements show character count, box width and scroll width in CSS pixels, and box height in CSS pixels.

| Theme | Viewport | Doc scroll | Card scroll | Title                 | Source link           | TeX edit              |
| ----- | -------- | ---------- | ----------- | --------------------- | --------------------- | --------------------- |
| light | 320      | 320        | 320         | 244 / 251 / 251 / 144 | 410 / 268 / 268 / 248 | 545 / 230 / 230 / 420 |
| dark  | 320      | 320        | 320         | 244 / 251 / 251 / 144 | 410 / 268 / 268 / 248 | 545 / 230 / 230 / 420 |

## Accessibility

| Check                            | Observation                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyboard order                   | Upload, output disclosure, resume and other intake actions; then review Refresh/Expand, status disclosure, filters, selector, Jump, source, decisions, reading disclosures and downloads in the review fixture. Visible focused elements were inside the available viewport across the matrix.                                                            |
| Enter, Space, Escape             | Enter activated Jump, links and decision recovery. Space activated Accept and toggled a disclosure. Escape left the inline disclosure and its focus intact. Jump focused Proposed edit and the next Tab reached Accept.                                                                                                                                   |
| Focus, state and poll            | After Accept focus moved to Undo, after a definite failure to Try again, and after expired authority to Refresh. The open explanation disclosure and scroll position survived polling.                                                                                                                                                                    |
| Announcements                    | Saving… → Accepted · saved. 4 findings need your decision.; 6 reads and 1 decision write(s) during observation. Chrome AX exposed one polite status region in the native review.                                                                                                                                                                          |
| Names, roles and states          | Chrome AX exposed Text inspected: 3 of 6 paragraphs, named links, buttons and native disclosures with expanded state. Accepted decision state and filters exposed aria-pressed. Intake label associated with the native file control.                                                                                                                     |
| Source link                      | On Calibration of Modern Neural Networks · Open source PDF · page 6, with new-tab information in its accessible name. Enter used the recorded URL. A file: target rendered no link. Public URL and safety logic are unchanged.                                                                                                                            |
| 44px primary target              | Upload 146×44px after a 41px first observation. At 320px, Accept 78×44px and the HTML export 294×44px. Other tested review buttons and disclosure summaries were at least 44px tall. Portal Continue in ChatGPT measured 44px. Portal navigation link text measured 21px for Open citation review and 24px for Open ChatGPT.                              |
| Composer simulation              | Expanded cases cleared the simulated composer for the tested enabled keyboard controls. Decision badge stayed Accepted across inline/expanded transitions.                                                                                                                                                                                                |
| Reduced motion and forced colors | Chrome forced colors showed a 2px focus ring, 2px selected-filter outline and outlined progress track and visible pressed decision border in both system palettes. Computed control transition duration was 0s.                                                                                                                                           |
| Scope of contrast measurements   | Computed sRGB contrast used visible text against its effective opaque background and applicable enabled control boundaries, progress and focus. Disabled controls and decorative dividers are excluded. Light and dark defaults and declared simulated host palettes were inspected. The accessibility tree does not substitute for screen-reader speech. |
| F1.3 / F1.4                      | Native expiry required reconnecting the RAi app then Refresh, held the same reference and suppressed new decisions. Portal 401 showed website sign-in and kept the page. No picker showed attachment guidance, and no picker/import/save action.                                                                                                          |

## Computed contrast ratios

| Theme | State   | Host tokens                                          | Samples | Text min | Focus min | Other non-text min |
| ----- | ------- | ---------------------------------------------------- | ------- | -------- | --------- | ------------------ |
| light | review  | Theme defaults                                       | 90      | 5.36     | 4.695     | 5.36               |
| light | review  | #fffdfa, #f4efe9, #eee7e0, #201f1e, #615c58, #aca6a0 | 90      | 5.777    | 4.624     | 5.777              |
| light | intake  | Theme defaults                                       | 23      | 5.36     | 4.695     | 5.742              |
| light | long    | Theme defaults                                       | 90      | 5.36     | 4.695     | 5.36               |
| light | running | Theme defaults                                       | 89      | 5.36     | 4.695     | 5.36               |
| light | retry   | Theme defaults                                       | 90      | 5.36     | 4.695     | 5.36               |
| light | expiry  | Theme defaults                                       | 83      | 5.36     | 4.695     | 5.36               |
| dark  | review  | Theme defaults                                       | 90      | 6.457    | 8.62      | 6.457              |
| dark  | review  | #1b2027, #282f38, #323b46, #f2f4f7, #c5ccd6, #697483 | 90      | 8.354    | 8.765     | 8.354              |
| dark  | intake  | Theme defaults                                       | 23      | 6.457    | 8.62      | 7.766              |
| dark  | long    | Theme defaults                                       | 90      | 6.457    | 8.62      | 6.457              |
| dark  | running | Theme defaults                                       | 89      | 6.457    | 8.62      | 6.457              |
| dark  | retry   | Theme defaults                                       | 90      | 6.457    | 8.62      | 6.457              |
| dark  | expiry  | Theme defaults                                       | 83      | 6.457    | 8.62      | 6.457              |

## Portal project reflow

| Viewport | Document scroll width | Focus          |
| -------- | --------------------- | -------------- |
| 320      | 320                   | detail-heading |
| 360      | 360                   | detail-heading |
| 390      | 390                   | detail-heading |
| 768      | 768                   | detail-heading |
| 1120     | 1120                  | detail-heading |

## Portal browser states

| Width | State       | Document scroll width | Focused element | Status                                                                          | Action  |
| ----- | ----------- | --------------------- | --------------- | ------------------------------------------------------------------------------- | ------- |
| 390   | current     | 390                   | detail-heading  | Rows rendered                                                                   | —       |
| 390   | stale       | 390                   | detail-heading  | Rows rendered                                                                   | —       |
| 390   | empty       | 390                   | detail-heading  | No saved ChatGPT reviews for this project yet.                                  | —       |
| 390   | changed     | 390                   | detail-heading  | The saved reviews changed. Refresh the list.                                    | Refresh |
| 390   | unavailable | 390                   | detail-heading  | Saved reviews couldn't be loaded. Try again.                                    | Retry   |
| 390   | auth        | 390                   | detail-heading  | Your session expired. Sign in again to see saved ChatGPT reviews. Sign in again | —       |
| 390   | missing     | 390                   | detail-heading  | Saved ChatGPT reviews aren't available on this server yet.                      | —       |
| 1120  | current     | 1120                  | detail-heading  | Rows rendered                                                                   | —       |
| 1120  | stale       | 1120                  | detail-heading  | Rows rendered                                                                   | —       |
| 1120  | empty       | 1120                  | detail-heading  | No saved ChatGPT reviews for this project yet.                                  | —       |
| 1120  | changed     | 1120                  | detail-heading  | The saved reviews changed. Refresh the list.                                    | Refresh |
| 1120  | unavailable | 1120                  | detail-heading  | Saved reviews couldn't be loaded. Try again.                                    | Retry   |
| 1120  | auth        | 1120                  | detail-heading  | Your session expired. Sign in again to see saved ChatGPT reviews. Sign in again | —       |
| 1120  | missing     | 1120                  | detail-heading  | Saved ChatGPT reviews aren't available on this server yet.                      | —       |

## Copy matrix

### Native intake controls

- Start with your manuscript
- Upload manuscript
- Attach a manuscript PDF or LaTeX/BibTeX source ZIP to your message.
- What each input produces
- Resume a saved review
- Ask ChatGPT: 'Reopen my saved RAi review'
- Choose saved files
- GitHub manuscript repository URL
- Open repository

### Native pre-upload summary

- A manuscript PDF gives you an HTML report with page-anchored recommendations. Your original PDF stays unchanged. A LaTeX/BibTeX source ZIP gives you an HTML review report, plus a project ZIP with accepted edits and a ZIP of only the changed TeX/Bib files. Your review and decisions are saved in ChatGPT's RAi app.

### Native intake status

- Waiting for manuscript text to be extracted
- Keep this card open while RAi reads the available text.
- More source files are needed
- Choose the missing files with their original names or upload the original project ZIP.
- Review in progress
- Findings appear here as ChatGPT records them.
- Review the available text
- Review the scope and evidence limits shown with the findings.

### Manuscript PDF

- Your original PDF stays unchanged.
- rai-review.html contains page-anchored recommendations and all decisions.
- Reopen your saved review and decisions in ChatGPT's RAi app.
- RAi reads available PDF text only. Scanned pages yield no text. There is no OCR or edited PDF.

### Complete LaTeX/BibTeX source ZIP

- Your original ZIP and its files and assets are preserved.
- rai-review.html records the findings and decisions. rai-corrected-project.zip keeps the project files and assets with only accepted edits applied. rai-accepted-sources.zip contains only changed TeX/Bib files.
- RAi stores an owned source snapshot and a native review. Reopen your saved review and decisions in ChatGPT's RAi app.
- RAi reviews available source text. It does not inspect compiled layout. Source ZIP downloads require accepted edits.

### Selected TeX/Bib/asset files

- Your original files are preserved.
- rai-review.html records the findings and decisions. rai-corrected-project.zip keeps the project files and assets with only accepted edits applied. rai-accepted-sources.zip contains only changed TeX/Bib files.
- RAi stores the prepared set of supplied files and a native review. Reopen your saved review and decisions in ChatGPT's RAi app.
- These outputs cover only the files you supplied. RAi reviews available source text. It does not inspect compiled layout. Source ZIP downloads require accepted edits.

### Supporting-paper PDF

- Your manuscript and the supporting PDF stay unchanged. The paper is attached as evidence for the current manuscript.
- The evidence includes inspected page text and any access and identity limits.
- The portal’s Supporting papers section lists each paper and shows any available page text.
- Changing a supporting paper invalidates older decisions. Only available PDF text can be inspected, and paper identity is supplied by you.

### Review status labels

- Review status
- Outputs and counts
- Text inspected: 12 of 12 paragraphs

### 100% inspected with three pending

- 3 findings need your decision
- All available text inspected (12 of 12 paragraphs)
- Text inspected: 12 of 12 paragraphs
- Saved
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs
- No outputs listed.

### Finished, save failed

- No decisions left
- All available text inspected (12 of 12 paragraphs)
- Text inspected: 12 of 12 paragraphs
- Not saved
- 0 accepted · 2 rejected · 1 marked unresolved
- Outputs
- No outputs listed.

### Finished, stale source

- No decisions left
- All available text inspected (12 of 12 paragraphs)
- Text inspected: 12 of 12 paragraphs
- Saved · Source is stale. The manuscript or supporting papers changed.
- 0 accepted · 2 rejected · 1 marked unresolved
- Outputs in this snapshot
- No outputs listed.

### All available partial text

- 3 findings need your decision
- All available text inspected (12 of 12 paragraphs)
- Scope: Available text only.
- Text inspected: 12 of 12 paragraphs
- Saved
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs
- No outputs listed.

### Finished partial sweep

- 3 findings need your decision
- 8 of 12 paragraphs inspected
- Scope: Available text only.
- Text inspected: 8 of 12 paragraphs
- Saved
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs
- No outputs listed.

### Supplied files only

- 3 findings need your decision
- All available text inspected (12 of 12 paragraphs)
- Scope: Available text from only the files you supplied.
- Text inspected: 12 of 12 paragraphs
- Saved
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs
- No outputs listed.

### Running review

- 3 findings need your decision
- 8 of 12 paragraphs inspected so far. Inspection is still running.
- Text inspected: 8 of 12 paragraphs
- Saving…
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs
- No outputs listed.

### No findings

- No concerns were recorded in the text inspected
- All available text inspected (12 of 12 paragraphs)
- Text inspected: 12 of 12 paragraphs
- Saved
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs
- No outputs listed.

### PDF recommendation accepted

- No decisions left
- All available text inspected (12 of 12 pages)
- Text inspected: 12 of 12 pages
- Saved
- 1 accepted · 2 rejected · 1 marked unresolved
- Outputs
- Ready: page-anchored review report (HTML)
- Unavailable: project with accepted edits (ZIP) — PDF mode exports accepted text recommendations, not a rewritten original PDF.

### LaTeX with no accepted edits

- 3 findings need your decision
- All available text inspected (12 of 12 paragraphs)
- Text inspected: 12 of 12 paragraphs
- Saved
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs
- Ready: review report (HTML)
- Unavailable: project with accepted edits (ZIP) — Accept a supported source edit first.
- Unavailable: changed TeX/Bib files (ZIP) — Accept a supported source edit first.

### Saved snapshot checking

- 3 findings need your decision
- All available text inspected (12 of 12 paragraphs)
- Text inspected: 12 of 12 paragraphs
- Saved snapshot – checking latest
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs in this snapshot
- No outputs listed.

### Snapshot unavailable

- 3 findings need your decision
- All available text inspected (12 of 12 paragraphs)
- Text inspected: 12 of 12 paragraphs
- Saved snapshot – latest status unavailable
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs in this snapshot
- No outputs listed.

### Connection expired

- 3 findings need your decision
- All available text inspected (12 of 12 paragraphs)
- Text inspected: 12 of 12 paragraphs
- Saved · Access blocked. Check your RAi connection in ChatGPT.
- 0 accepted · 0 rejected · 0 marked unresolved
- Outputs in this snapshot
- No outputs listed.

### Finding controls

- Jump to proposed edit
- Why this needs attention
- Your manuscript
- Source evidence
- Evidence limits
- Proposed edit
- Accept
- Reject
- Unresolved
- Undo
- Read the full explanation
- View complete inspected passage
- Source and extraction details
- View exact source changes

### Decision status and actions

- Saving…
- Not confirmed yet. Your decision may have been saved. Checking the current review…
- Saved.
- Not confirmed yet. Your decision may have been saved. Refresh to check the current review.
- Not confirmed yet. The saved review changed. Check the current decision before choosing again.
- Connection expired. Reconnect the RAi app in ChatGPT, then refresh this review.
- Source changed. The manuscript or supporting papers changed. Start a fresh review in ChatGPT.
- Not saved.
- Not saved. RAi could not store your decision.
- Try again
- Refresh
- Accepted · saved. 4 findings need your decision.

### Output download labels and recovery

- Download page-anchored review report (HTML)
- Download review report (HTML)
- Download project with accepted edits (ZIP)
- Download changed TeX/Bib files (ZIP)
- Retry download
- Direct download
- ChatGPT did not deliver this download. Try again, or choose a direct download.
- The operation was interrupted. You can try again.

### Portal review path and PDF expectation

- This portal's review page is the legacy LaTeX/BibTeX source-review path.
- Native PDF reviews and decisions are saved in ChatGPT's RAi app and are not shown here yet. rai-review.html contains page-anchored recommendations and all decisions. Your original PDF stays unchanged.

### Portal supporting papers

- Manage supporting papers
- Add a supporting paper
- Paper identity (supplied by you)
- Choose a bibliography entry or enter details
- Enter paper details
- Upload permitted, searchable PDFs up to 10 MB each. RAi extracts up to 20 pages of text across 10 supporting papers and up to 40,000 text characters per PDF. Larger or incomplete extractions are marked partial. No OCR.
- This PDF is locked. Upload an unlocked copy.
- This PDF has no searchable text. Upload a text-based PDF; OCR is not available.
- Extraction is incomplete. Only the text displayed below is available for review. Replace with a searchable or shorter PDF to recover missing text.
- Technical details

### Portal project and saved list

- Your citation projects
- Import a draft
- Owned projects
- Last changed &lt;date&gt;
- Saved reviews in ChatGPT
- Loading saved ChatGPT reviews…
- &lt;format&gt; · Saved &lt;date&gt; · Current
- &lt;format&gt; · Saved &lt;date&gt; · Source changed – history only
- Decisions are kept as history. Start a fresh review of the current draft instead.
- No saved ChatGPT reviews for this project yet.
- Saved ChatGPT reviews aren't available on this server yet.
- Your session expired. Sign in again to see saved ChatGPT reviews.
- Sign in again
- The saved reviews changed. Refresh the list.
- Saved reviews couldn't be loaded. Try again.
- Refresh
- Retry
- Show more
- Continue in ChatGPT
- Start a fresh review
- Open ChatGPT

### Portal handoff

- Copy a request, then open ChatGPT and paste it with the RAi app connected.
- Request copied. Open ChatGPT and paste it with the RAi app connected.
- Copy this request into ChatGPT with the RAi app connected: &lt;request&gt;
- Use RAi to reopen my saved review of "&lt;manuscript name&gt;" from &lt;date&gt; in project "&lt;project title&gt;". Find it in my saved reviews and reopen that existing review. Ask me to choose by title and saved time if the match is ambiguous.
- Use RAi to start a fresh review of the current draft in project "&lt;project title&gt;". Keep the older review and its decisions as history.

### Native handoff

- Use RAi to find my saved reviews. Use rai_project_list if you need to identify the project, then use rai_review_list to list its saved reviews. If there is more than one match, ask me to choose by title and saved time. Reopen the chosen current review with rai_review_panel using its saved handle internally. Keep its version and decisions. Do not start a new review or import. If the source changed, tell me its decisions are kept as history.
- Asking ChatGPT to find your saved reviews…
- Continue in ChatGPT to choose or reopen your saved review.
- Couldn't send the request. Try again or ask ChatGPT to reopen your saved review.

## F6 follow-up

- **Executable SHA** `5cbaa572d6cacd94b31ccef158cb764a4f0667af`
- **Starting checkpoint** `d229af17270e19a268927c5c8ab3156fcd6aec9a`
- **Commit** Keep informed finding decisions within reach

Chrome 158, controlled preview, 844px viewport height and exact card widths. The offsets start at RAi citation review. The fixture and browser are the same as in the baseline rerun.

At 390×844 the decision row moved from 1578px to 1205px, 45px inside the 1250px goal. Source evidence moved from 875px to 807px and Proposed edit from 1302px to 1115px. The selected quote, locator and limits precede the edit and decisions.

| Trial                                                                             | Decision row px | Saved from prior px | Kept  |
| --------------------------------------------------------------------------------- | --------------- | ------------------- | ----- |
| Baseline                                                                          | 1578            | —                   | —     |
| Semantic inline comparison with full before/after in the exact changes disclosure | 1435            | 143                 | true  |
| Secondary provenance and named source link in Source and extraction details       | 1356            | 79                  | true  |
| Compact finding spacing under the narrow container rule                           | 1205            | 151                 | true  |
| Tighten banner and finding selector                                               | —               | —                   | false |

| Theme | Card | Viewport | Doc / card scroll | Evidence before → after | Evidence height before → after | Edit before → after | Comparison height before → after | Decision before → after | First decision button | Card height before → after | Decision target heights | Decision follows edit | Screenshot                                 |
| ----- | ---- | -------- | ----------------- | ----------------------- | ------------------------------ | ------------------- | -------------------------------- | ----------------------- | --------------------- | -------------------------- | ----------------------- | --------------------- | ------------------------------------------ |
| light | 320  | 320      | 320 / 320         | 918 → 848               | 439 → 326                      | 1389 → 1197         | 256 → 77                         | 1688 → 1307             | 1307                  | 2431 → 2044                | 44 / 44 / 44            | true                  | f6-followup-light-inline-320-viewport.png  |
| light | 390  | 390      | 390 / 390         | 875 → 807               | 396 → 286                      | 1302 → 1115         | 233 → 56                         | 1578 → 1205             | 1205                  | 2321 → 1941                | 44 / 44 / 44            | true                  | f6-followup-light-inline-390-viewport.png  |
| light | 768  | 768      | 768 / 768         | 655 → 655               | 413 → 335                      | 1123 → 1044         | 122 → 44                         | 1288 → 1129             | 1129                  | 1999 → 1840                | 44 / 44 / 44            | true                  | f6-followup-light-inline-768-viewport.png  |
| light | 1120 | 1120     | 1120 / 1120       | 655 → 655               | 336 → 264                      | 1045 → 974          | 98 → 44                          | 1187 → 1059             | 1059                  | 1898 → 1770                | 44 / 44 / 44            | true                  | f6-followup-light-inline-1120-viewport.png |
| dark  | 320  | 320      | 320 / 320         | 918 → 848               | 439 → 326                      | 1389 → 1197         | 256 → 77                         | 1688 → 1307             | 1307                  | 2431 → 2044                | 44 / 44 / 44            | true                  | f6-followup-dark-inline-320-viewport.png   |
| dark  | 390  | 390      | 390 / 390         | 875 → 807               | 396 → 286                      | 1302 → 1115         | 233 → 56                         | 1578 → 1205             | 1205                  | 2321 → 1941                | 44 / 44 / 44            | true                  | f6-followup-dark-inline-390-viewport.png   |
| dark  | 768  | 768      | 768 / 768         | 655 → 655               | 413 → 335                      | 1123 → 1044         | 122 → 44                         | 1288 → 1129             | 1129                  | 1999 → 1840                | 44 / 44 / 44            | true                  | f6-followup-dark-inline-768-viewport.png   |
| dark  | 1120 | 1120     | 1120 / 1120       | 655 → 655               | 336 → 264                      | 1045 → 974          | 98 → 44                          | 1187 → 1059             | 1059                  | 1898 → 1770                | 44 / 44 / 44            | true                  | f6-followup-dark-inline-1120-viewport.png  |

In light and dark, Enter on Jump to proposed edit focused Proposed edit and the next Tab focused Accept with a visible outline. Chrome exposed the Removed and Added names on deletion and insertion nodes. The unsupported abstract retained its exact quote and visible Abstract only limit above the edit, with Accept disabled.

Removing the insertion or deletion from the inline comparison reconstructs the exact corresponding proposal text. The full before/after remains in View exact source changes. Longer or multiline wording uses the full comparison.

The target was met before step 4. The banner and finding selector were kept, and the historical 1133px experiment remains rejected because it moved decisions ahead of the evidence and edit.

| Theme | Semantic span | Foreground         | Background         | Contrast | Decoration   |
| ----- | ------------- | ------------------ | ------------------ | -------- | ------------ |
| light | DEL           | rgb(157, 53, 45)   | rgb(252, 242, 240) | 6.407    | line-through |
| light | INS           | rgb(39, 99, 67)    | rgb(255, 255, 255) | 7.114    | underline    |
| dark  | DEL           | rgb(255, 180, 171) | rgb(57, 42, 41)    | 8.046    | line-through |
| dark  | INS           | rgb(168, 220, 197) | rgb(33, 33, 33)    | 10.511   | underline    |

| Check                                | Result                                                        |
| ------------------------------------ | ------------------------------------------------------------- |
| pnpm build:chatgpt-ui                | Passed                                                        |
| pnpm typecheck                       | Passed                                                        |
| Focused Vitest unit files            | 205 passed, 0 failed in nine files                            |
| Focused Vitest e2e files             | 23 passed, 0 failed in three files                            |
| ESLint and Prettier on changed files | Passed                                                        |
| Full pnpm verify at follow-up SHA    | Outside this run. The user was already running it on d229af1. |

## Synthetic screenshots

| File                                                                                                                   | SHA-256                                                            |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [dark-200-default.png](./chatgpt-ux-jad-20261204/dark-200-default.png)                                                 | `9527874dcc351891939f0b81ba90f3bd63bd2664961f59ad95550370aca7caa4` |
| [dark-200-spaced.png](./chatgpt-ux-jad-20261204/dark-200-spaced.png)                                                   | `cc134d86f47832e382e4f52f3af450907e452acddcc888f559e43295f3112965` |
| [dark-400-default.png](./chatgpt-ux-jad-20261204/dark-400-default.png)                                                 | `b9e34f5310554abf3249fc945da28299aee3f297645aa19764c93cf258dd75e1` |
| [dark-400-spaced.png](./chatgpt-ux-jad-20261204/dark-400-spaced.png)                                                   | `5e25e63579c06b6fd96d43db22d7884b4f22788da21524d63ccf1b220e58394a` |
| [dark-expanded-1120-viewport.png](./chatgpt-ux-jad-20261204/dark-expanded-1120-viewport.png)                           | `6ddff3e206c5d676b2b1d26558a4a75d31b96bf6a658d780003da1d9ab35dcc6` |
| [dark-expanded-320-viewport.png](./chatgpt-ux-jad-20261204/dark-expanded-320-viewport.png)                             | `7b008af78971808212d87aca7d437ca0f4aca49c351eaf81e507f06f9ad6348c` |
| [dark-expanded-360-viewport.png](./chatgpt-ux-jad-20261204/dark-expanded-360-viewport.png)                             | `5b2e68197f2a85728a84708b8e120cb5b987df87ad50961e0168edc164cff17f` |
| [dark-expanded-390-embedded.png](./chatgpt-ux-jad-20261204/dark-expanded-390-embedded.png)                             | `7bb36a02cf6ba84979b5f4f281fd635054beb8481e5bcd8907817fcc5dd453b5` |
| [dark-expanded-390-viewport.png](./chatgpt-ux-jad-20261204/dark-expanded-390-viewport.png)                             | `956381b990fc3f02aad0bebff09c2102ec8c782b12929950ae484f6fcb8e0fbe` |
| [dark-expanded-768-viewport.png](./chatgpt-ux-jad-20261204/dark-expanded-768-viewport.png)                             | `ecdf7a4feb02d0143e24b6044c17c9109914faef3500ee41350965e2af37d38a` |
| [dark-forced-colors.png](./chatgpt-ux-jad-20261204/dark-forced-colors.png)                                             | `bfeb2012fad06f0df1f405c19e21ed1bdc2f1333a7208366077f4255a7c0a8a9` |
| [dark-inline-1120-viewport.png](./chatgpt-ux-jad-20261204/dark-inline-1120-viewport.png)                               | `311a259056590ff93720774af40cecaea6e209519eb20e416e7e04cf3c0a84a9` |
| [dark-inline-320-viewport.png](./chatgpt-ux-jad-20261204/dark-inline-320-viewport.png)                                 | `b9e34f5310554abf3249fc945da28299aee3f297645aa19764c93cf258dd75e1` |
| [dark-inline-360-viewport.png](./chatgpt-ux-jad-20261204/dark-inline-360-viewport.png)                                 | `3bfee54724495637c57cded17340259c54f28d62327c63d1b26c69855cfca34b` |
| [dark-inline-390-embedded.png](./chatgpt-ux-jad-20261204/dark-inline-390-embedded.png)                                 | `b73145ee1a3b0bc2e27560086283595624e40d371e8b2b972e8dc6ad56408db4` |
| [dark-inline-390-viewport.png](./chatgpt-ux-jad-20261204/dark-inline-390-viewport.png)                                 | `1c546ca1459a502ee3a8ef62791f20dad9e0d3e7577bbb7987d3ea3b3f67b871` |
| [dark-inline-768-viewport.png](./chatgpt-ux-jad-20261204/dark-inline-768-viewport.png)                                 | `4231a389f891a6f01756d9ec847a3306a6446cb06147a1e245ddd3de981acddd` |
| [dark-long-text-spacing.png](./chatgpt-ux-jad-20261204/dark-long-text-spacing.png)                                     | `2bb764e7f9cf598d6c8c6a20f5e80f00a9eeefaa73c5ac1913a84a37a46843c8` |
| [exact-evidence-1120.png](./chatgpt-ux-jad-20261204/exact-evidence-1120.png)                                           | `8e472b0e8db441c60988d404a1a11d7599ea7ce9161344642cb786de2d8eb9c8` |
| [exact-evidence-390.png](./chatgpt-ux-jad-20261204/exact-evidence-390.png)                                             | `359e1b3cb859238825a75e1bceae91acdae4021c6f22d426ad987da523930995` |
| [light-200-default.png](./chatgpt-ux-jad-20261204/light-200-default.png)                                               | `194a2d11ac7f20ffd777fc5678ec37090809d3702be97fc2029f727084ac9839` |
| [light-200-spaced.png](./chatgpt-ux-jad-20261204/light-200-spaced.png)                                                 | `35411e790f6e7d8b8aa78b990aded3147d6086a2b4698eab4249fb2950fcf325` |
| [light-400-default.png](./chatgpt-ux-jad-20261204/light-400-default.png)                                               | `62b9ce95cb39c993d5cf4183d181d254b0b4a22898731a5d6ed9e61d72c22376` |
| [light-400-spaced.png](./chatgpt-ux-jad-20261204/light-400-spaced.png)                                                 | `38505c9333db32eab3948749f1b05126d8c77fc0d2b537ffefe8da091c9f1732` |
| [light-expanded-1120-viewport.png](./chatgpt-ux-jad-20261204/light-expanded-1120-viewport.png)                         | `304275c5dbade3f936ebd59bd3baed6c682e5c4da99c16357c815a3d52cdc36e` |
| [light-expanded-320-viewport.png](./chatgpt-ux-jad-20261204/light-expanded-320-viewport.png)                           | `1fbe30589fa79a6add2872efc4bd4b82b4cbc14d1f1df2fdcab8ba40bacf6f2a` |
| [light-expanded-360-viewport.png](./chatgpt-ux-jad-20261204/light-expanded-360-viewport.png)                           | `12314316eedecf66a6b67c13a427d17cbccde85b17f96ae69177fa58df000230` |
| [light-expanded-390-embedded.png](./chatgpt-ux-jad-20261204/light-expanded-390-embedded.png)                           | `897ff80010cb72a252f30f87d9d29cb96eeda5d0aab2a33114cb59a53d1bf2be` |
| [light-expanded-390-viewport.png](./chatgpt-ux-jad-20261204/light-expanded-390-viewport.png)                           | `271ca68debca2298e628d57c44ea9bbc766054a752439ed16a06f7da47bbc515` |
| [light-expanded-768-viewport.png](./chatgpt-ux-jad-20261204/light-expanded-768-viewport.png)                           | `5933882d6857ce5e7a9f67b6b6bfd5544eaa74221ddd051a42be3d8173c7dbfb` |
| [light-forced-colors.png](./chatgpt-ux-jad-20261204/light-forced-colors.png)                                           | `3f4c2da1ae9f0a8e2116014a9f10f80d6e5a790ae578e8a415428cb17bdbe0e6` |
| [light-inline-1120-viewport.png](./chatgpt-ux-jad-20261204/light-inline-1120-viewport.png)                             | `d57ff034c8f5a9461ff8037a8ee4061241f6b56e90229689852d04edda12aff1` |
| [light-inline-320-viewport.png](./chatgpt-ux-jad-20261204/light-inline-320-viewport.png)                               | `62b9ce95cb39c993d5cf4183d181d254b0b4a22898731a5d6ed9e61d72c22376` |
| [light-inline-360-viewport.png](./chatgpt-ux-jad-20261204/light-inline-360-viewport.png)                               | `6a56ca0369cd2efe5ad75c1e0556f4070f896ca52c64e429aed3252e58a39da7` |
| [light-inline-390-embedded.png](./chatgpt-ux-jad-20261204/light-inline-390-embedded.png)                               | `13b609cd8925bc8cb9f8ed8f18bd413860799921d1240b849e136062f3c11651` |
| [light-inline-390-viewport.png](./chatgpt-ux-jad-20261204/light-inline-390-viewport.png)                               | `2e76ae93e37d27da894e3aaab0bfef2d01fbf4815d41149c32c1c11d74a8158c` |
| [light-inline-768-viewport.png](./chatgpt-ux-jad-20261204/light-inline-768-viewport.png)                               | `a618543db6fe66ee5b24baf213478bf966122c2e6c03601543d7f12d8019cd57` |
| [light-long-text-spacing.png](./chatgpt-ux-jad-20261204/light-long-text-spacing.png)                                   | `0195b767179587fe7432bc56ea77cce28f3249692694eef5889ca18164adb929` |
| [native-intake-390.png](./chatgpt-ux-jad-20261204/native-intake-390.png)                                               | `e80e8bcff7b1370f49f31afa5a178efc77c3fdbcbb9781e00a157cf19d6e973e` |
| [portal-current-1120.png](./chatgpt-ux-jad-20261204/portal-current-1120.png)                                           | `471409404b283d7fcafaca58b59577da87356380d9b3f7a7631ceea22f299355` |
| [portal-current-390.png](./chatgpt-ux-jad-20261204/portal-current-390.png)                                             | `079cd08b56c8b525251f903c83be2b9dc993b18522349d4cb16aca8edf5d8e66` |
| [portal-stale-1120.png](./chatgpt-ux-jad-20261204/portal-stale-1120.png)                                               | `2464ece99ff3cb19cb274fb04e64efeccba235d0ceeca67d1501ef5a143a9a68` |
| [portal-stale-390.png](./chatgpt-ux-jad-20261204/portal-stale-390.png)                                                 | `38fae1033921a686299ceea08a7a0ee0b25f66ad10193cce9c5a4e0be63f736e` |
| [f6-followup-light-inline-320-viewport.png](./chatgpt-ux-jad-20261204/f6-followup-light-inline-320-viewport.png)       | `1f59e8281cbcf2d55af5f1b1f40d6f650385509110a55940f3d1d9fec088ce62` |
| [f6-followup-light-inline-390-viewport.png](./chatgpt-ux-jad-20261204/f6-followup-light-inline-390-viewport.png)       | `e3c27e8d9dde74456c22b0c890cda03761a22bb5df0d08f7942c9b41b89a2e97` |
| [f6-followup-light-inline-768-viewport.png](./chatgpt-ux-jad-20261204/f6-followup-light-inline-768-viewport.png)       | `906fd5e5ba26f5b4981aba338b749418d58e9cc381a91b766b468efaf1cb2132` |
| [f6-followup-light-inline-1120-viewport.png](./chatgpt-ux-jad-20261204/f6-followup-light-inline-1120-viewport.png)     | `2b2178f0b30c0bddcf8ecb2033460813303cadc51e2c023fa8a45133dbee81ad` |
| [f6-followup-dark-inline-320-viewport.png](./chatgpt-ux-jad-20261204/f6-followup-dark-inline-320-viewport.png)         | `6885a92279fd9746d03c0fd1df89666f90ff08cc6b535de87e414ccbb32611d9` |
| [f6-followup-dark-inline-390-viewport.png](./chatgpt-ux-jad-20261204/f6-followup-dark-inline-390-viewport.png)         | `095f34890ac434cd325b0c5fbd3068509c452cf7efc0d68444e4b9082ce1feae` |
| [f6-followup-dark-inline-768-viewport.png](./chatgpt-ux-jad-20261204/f6-followup-dark-inline-768-viewport.png)         | `af9b6716757beeb612e75bc8cdee40c04ca1cf04d47ab5201d132da8543a7ee9` |
| [f6-followup-dark-inline-1120-viewport.png](./chatgpt-ux-jad-20261204/f6-followup-dark-inline-1120-viewport.png)       | `344f1311ddcd4bf17c005f626d468bf977dd5c1fa80a1abbaf9c5adc6fd2d239` |
| [f6-followup-inline-replacement-light-390.png](./chatgpt-ux-jad-20261204/f6-followup-inline-replacement-light-390.png) | `23de0f6d68e7ca77dd5bf61b6091af8bc9981a0689050174ae5798a530683f9e` |
| [f6-followup-inline-replacement-dark-390.png](./chatgpt-ux-jad-20261204/f6-followup-inline-replacement-dark-390.png)   | `1db0e39e67608c4de37d406320b655fc17be62ec1a71cbec4f4ba15203b582ac` |

## Local log hashes

| Ignored local file      | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| format-candidate.log    | `4a5b695c650786cb4d4ee7cc4741b66e30d8b49e20225c4c50fb028c20b69aaf` |
| verify.log              | `f84ac3adb02f67f2aaddcd751173c46801fee866cea4ca701231d7305331de57` |
| verify-final.log        | `55f07c19828f085b2dc7b0069c8307a615d5f44bacab670059fa0cd5ccfe0619` |
| verify-candidate.log    | `50e9512504593ac201ccb084d24f8283156fc97c968c753ea3556d4e4ea45dcd` |
| base-openrouter.log     | `25fae9f450b982b86765bbfbd14cd2788f9c895d9b28faa867892c35c3aa03d7` |
| base-worktree-test.log  | `0368c2d5be92146f9b70e22dc8a6b9340f49f4ce59f0fad4fce01ac29a9d0aa6` |
| f6-followup/focused.log | `58a23e19f3356f0d5a96d55af84833a06ea93b2fb9231d42cebcf4d249c91583` |

## Proposed shared-doc updates

| Document       | Proposal                                                                                                                                                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Failure matrix | Document authoritative confirmation, one read on an uncertain decision, same-attempt explicit retry, and abort on source or authority change. Distinguish portal HTTP 401 from native reconnect and list 404/409/503 from empty results.                                                 |
| Threat model   | Keep source link text and exact evidence inert, preserve publicSourceUrl validation, keep resume prompts free of opaque handles and cursors, and keep source-generation fences and approved edits authoritative on the service.                                                          |
| Contract notes | Preserve rai-review-panel@1 and ReviewBridge. Describe the portal list as read-only and fixture-backed in this branch, native resume as the existing saved panel, and current/stale history as separate from legacy review records. Include the required composed resource/cache checks. |

## Release gates

| Gate | Observation                                                                                           |
| ---- | ----------------------------------------------------------------------------------------------------- |
| G0   | Local implementation SHA, dependencies and environment recorded. A composed release SHA remains open. |
| G1   | F6-A1 passed in the controlled browser. Final composed CI and peer review are pending.                |
| G2   | Native account journey, old cards, restart/reconnect and actual downloads require the live host.      |
| G3   | Physical researcher pilot remains outside this UI pass.                                               |
| G4   | Matched comparative value study remains outside this UI pass.                                         |

## Remaining gaps

- Live ChatGPT native host, old conversation resource/cache behavior and composer/keyboard acceptance.
- Fresh account with ordinary ZIP intake, native upload attachment and reconnect on the same review.
- Amir’s list API/MCP, durable resume and merged contract/authority checks.
- Physical screen-reader walkthrough. Actual Chrome keyboard and accessibility-tree checks ran.
- Physical X2 participant study, matched comparison and any regrade.
- Final composed CI and any stage blocked by the local full verifier.
