# Detailed ChatGPT-native UX implementation plan

Source pin: `9dbeb54b58e1f93dcc0076fd077114f8cd942b23`. Priority: finish the two implementation issues today, 4 December 2026 (Asia/Beirut).

**Read [the parallel ownership/contract first](parallel-contract.md). The dependencies below describe final integration checks; they are not reasons for one owner to wait for the other.**

Finish the ordinary researcher journey from manuscript intake through evidence inspection, explicit decisions, saved-state recovery and a usable output, closing every F1-F8 finding while preserving existing trust boundaries.

Core estimate: 7.5-15.5 focused person-hours across the two workstreams, approximately 1-2 working days for one contributor and a same-day target with two contributors where access/integration cooperate. First useful tranche: about 3-6 focused hours. The separate researcher study is outside today's implementation scope.

## Product decisions

- ChatGPT is the primary review experience; the portal supports project/source management and a truthful fallback handoff.
- The original PDF stays unchanged; PDF-mode recommendations are exported as the existing rai-review.html. LaTeX supports rai-corrected-project.zip and rai-accepted-sources.zip with accepted edits only.
- Existing responsive layout, readable labels, source links and recovery mechanisms are integration/verification work first, not greenfield implementations.
- Native saved reviews use citation_chat_reviews. The portal's existing saved-report API uses the legacy owned-review journal. Resume uses native panel/read; the plan does not silently synchronize or merge decision stores.
- Use existing review metadata and index for a bounded read-only listing first. No new migration, OCR, full PDF editor, provider expansion, backend model inference or automatic approval is assumed.
- Jad owns presentation and interface files; Amir owns native service/store/transport behavior. Jiany composes the PRs and verifies the final native release. File ownership and the frozen wire contract are defined in parallel-contract.md.

## Input/output contract

| Input                            | Saved work                                                    | Deliverable                                                          | Boundary                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Manuscript PDF                   | Native review and decisions                                   | rai-review.html with physical-page recommendations and all decisions | Original PDF stays unchanged; no rewritten PDF is promised                                                                                 |
| Complete LaTeX/BibTeX source ZIP | Owned source snapshot and native review                       | rai-review.html                                                      | rai-corrected-project.zip preserves all originals/assets with accepted edits; rai-accepted-sources.zip contains only changed source copies |
| Selected TeX/Bib/assets          | Prepared source envelope and native review                    | rai-review.html plus selected-file scope qualification               | Same ZIP outputs, only for the supplied logical project; no complete repository inventory is claimed                                       |
| Supporting-paper PDF             | Evidence attached to the current manuscript/source generation | Inspected text/page evidence and explicit access/identity limits     | This is evidence, not a new manuscript; source changes invalidate older decisions                                                          |

## Full work packages

### R0: Freeze and reconcile the release baseline

**Owner:** Jiany / final integrator; the common base is supplied, so work can start now. **Estimate:** 0.5-1.5 focused hours (core implementation and targeted verification).

**Current status:** Candidate built and CI passed; integration and native acceptance pending

**Integration links, not start blockers:** none.

Use the supplied native base and preserve the #187 -> #194 ancestry; #191 is already incorporated in the parent. Both owners start from the published plan commit without waiting for main. The historical desktop and loopback workspaces are not the native release base.

**Implementation**

- [ ] **R0.1** Use the supplied native source pin 9dbeb54b58e1f93dcc0076fd077114f8cd942b23 and the published plan commit as the common base. Current main is 532bb4f; #191 is already incorporated into #187, and #194 includes that parent foundation. Record the release SHA, actual native/deployment status and source/resource hashes before final rollout.
- [ ] **R0.2** The integration path is #187 -> #194; #191 is already merged into the parent branch. Preserve that ancestry and current review gates. Both implementation PRs target codex/chatgpt-native-prototype and may be developed/tested independently; no parent-main merge is a coding prerequisite.
- [ ] **R0.3** Reuse the newer grouped/conditional endinput recovery and trusted direct-download preference already in the common base. Do not rebuild or revert those fixes. Resolve any genuinely remaining independent review finding and recheck the final composed executable SHA.
- [ ] **R0.4** Jiany owns the single final resource/cache-version bump and compatibility check. Amir and Jad keep ui-resource.ts, the existing panel contract and shared policy/docs frozen while implementing their disjoint files; provide separate evidence receipts for final consolidation.

**Acceptance**

- [ ] **R0-A1** (engineering verification) Given Release handoff inspection: One named candidate has an explicit base, parent PR order, ownership, actual deployment receipt, migration inventory and unresolved-gate list. Method: Document and Git inspection.
- [ ] **R0-A2** (engineering verification) Given Selected implementation base: The chosen base has a verified CI/engineering status and any blocker is named. Full verification of the final composed release is required later at G1, not misrepresented as completed by baseline selection. Method: CI plus local aggregate verification.
- [ ] **R0-A3** (engineering verification) Given Resource and saved-state compatibility plan: The old/new resource and reader compatibility matrix is documented against real baseline fixtures. Actual old-card/new-card native execution is repeated after composition at G2. Method: Native cache/reopen exercise plus resource security suite.

**Source references:** `src/chatgpt-review/ui-resource.ts`, `src/citation-projects/app.ts`, `scripts/validate.mjs`.

**Evidence:** Exact-SHA release manifest, required CI URL, local aggregate log hash, migration list, static-resource hashes and compatibility result.

**Rollback:** Keep the current verified 4e22c2f deployment receipt as the fallback reference. A rollback must remain compatible with any saved artifacts written by the new release; do not restore an incompatible reader or remove saved reviews.

### F1: Make one ordinary start and a recoverable connection path

**Owner:** Jad: entry/recovery UI; Amir: connection behavior. **Estimate:** 0.5-1 focused hours (core implementation and targeted verification).

**Current status:** Native intake exists; entry guidance and fresh-account journey need completion

**Integration links, not start blockers:** R0, F2, F4.

The main experience starts inside ChatGPT with ordinary manuscript files. The portal remains a project/source-management fallback. A portal session must never be displayed as proof of a working ChatGPT connection.

**Implementation**

- [ ] **F1.1** In ReviewPanelClient.empty(), lead with Upload manuscript and the truthful output explanation from F2. Keep saved-file and GitHub choices secondary. After import, surface only the next required action: waiting for extraction, missing original files, ready to review, or review in progress.
- [ ] **F1.2** In portal view.ts/review-view.ts, explain Open ChatGPT plus a generated natural-language request as the fallback handoff. Use only an actually supported host sendMessage path or ordinary ChatGPT URL; do not invent an app-opening deep link or require the researcher to type project IDs, source offsets or handles.
- [ ] **F1.3** Handle connector UNAUTHORIZED/FORBIDDEN separately from portal session expiry. Keep selected inputs and the current review reference where supported. Tell users to reconnect the RAi app in ChatGPT, then refresh/reopen the same review; do not create a replacement review or silently retry a consequential action.
- [ ] **F1.4** Detect absent host helpers and present the documented attachment/file-picker alternative. For account mismatch or unavailable access, stop with a clear next step using the stable RAi profile identity; do not merge identities by email, broaden permissions or copy developer credentials.

**Acceptance**

- [ ] **F1-A1** (engineering verification) Given Fresh researcher with an ordinary source ZIP: Can reach the review panel without CLI commands, developer bundles or manually supplied internal IDs; any assistance is recorded. Method: Native fresh-account walkthrough.
- [ ] **F1-A2** (engineering verification) Given Portal signed in but connector expired: The UI distinguishes the sessions, gives the correct reconnect action, and resumes the same saved review after reconnect without replaying Accept. Method: Native reconnect exercise.
- [ ] **F1-A3** (engineering verification) Given Host has no native file picker helper: An ordinary attachment/reselection route is shown; no nonexistent picker, import or successful save is claimed. Method: Existing bridge/client behavior tests and host walkthrough.
- [ ] **F1-A4** (engineering verification) Given Two different account identities: No foreign review/source is displayed and no account is silently relinked. Method: Authorization negative test.

**Source references:** `src/chatgpt-review/client.ts`, `src/chatgpt-review/host-bridge.ts`, `src/chatgpt-review/entry.ts`, `src/citation-projects/view.ts`, `src/citation-projects/review-view.ts`.

**Evidence:** Fresh-account steps, assistance count, time to first useful finding, sanitized auth-state transitions and screenshots.

**Rollback:** Restore the previous entry copy/control arrangement while retaining the truthful connection distinction and existing ownership/authentication guards. Do not delete imported projects.

### F2: State exactly what each input produces and where work is saved

**Owner:** Jad. **Estimate:** 0.25-0.5 focused hours (core implementation and targeted verification).

**Current status:** Outputs are implemented; entry and portal descriptions disagree

**Integration links, not start blockers:** R0.

Keep output capability descriptions in one small pure presentation helper. PDF-mode output is the existing page-anchored HTML recommendations report, not an edited PDF. Full project and changed-file ZIPs remain distinct.

**Implementation**

- [ ] **F2.1** Define shared, escaped display copy for manuscript PDF; source ZIP; selected TeX/Bib/assets; and supporting-paper PDF. Input type, original preservation, expected deliverable, save location and extraction limits must be stated before selection and again after preparation.
- [ ] **F2.2** Use the helper in native intake and portal copy. Clearly state that the current portal review screen is the legacy source-review path; native PDF findings are saved separately until F7 exposes native saved-review summaries. Avoid a blanket claim that every PDF review is chat-only or automatically synchronized to the portal.
- [ ] **F2.3** Keep the native labels Download page-anchored review report, Download project with accepted edits, and Download changed TeX/Bib files tied to the actual service export kind. Identify the report as HTML and the ZIP scope explicitly; retain all review decisions in the report and apply only accepted eligible edits to source exports.
- [ ] **F2.4** Distinguish preparation-ready, extraction-ready and review-complete. Scanned or partial PDFs must show available text and limitations; do not imply OCR, complete literature review or original-PDF layout editing.

**Acceptance**

- [ ] **F2-A1** (engineering verification) Given Researcher sees the intake before choosing a PDF: Before upload the screen correctly names HTML recommendations, original-PDF preservation and native save/resume location. Actual researcher prediction/comprehension is a separate X2 follow-up. Method: Rendered copy/format inspection now; participant comprehension under X2.
- [ ] **F2-A2** (engineering verification) Given One accepted, one rejected and one unresolved source proposal: Full ZIP preserves original assets and changes only accepted edits; changed-files ZIP contains only changed source copies; report labels all three decisions correctly. Method: Artifact byte/diff and compiler/report checks.
- [ ] **F2-A3** (engineering verification) Given Portal and native surfaces for the same PDF project: Descriptions accurately identify which saved store each screen can read, with no promise of a synchronized decision editor. Method: Cross-surface manual review.

**Source references:** `src/chatgpt-review/client.ts`, `src/chatgpt-review/service.ts`, `src/citation-projects/view.ts`, `src/citation-projects/review-view.ts`, `src/chatgpt-review/mcp.ts`.

**Proposed new files:** `src/citation-projects/review-output-copy.ts`.

**Evidence:** Input/output capability table, reviewed screenshots and hashes of representative actual outputs.

**Rollback:** Restore prior visual placement if needed, while retaining correct format and persistence wording. Avoid changing export bytes merely to change labels.

### F3: Ship and verify the responsive embedded-card fix

**Owner:** Jad. **Estimate:** 0.25-0.5 focused hours (core implementation and targeted verification).

**Current status:** Responsive fix is present in the 9dbeb54 base and was checked locally earlier; final composed native verification remains

**Integration links, not start blockers:** R0.

Reuse the existing named-container layout. A narrow card must stack even inside a wide browser. Keep the current safe-area strategy until actual host tests justify changing it.

**Implementation**

- [ ] **F3.1** Preserve the existing container: rai-review / inline-size and 720px/420px container rules, including viewport fallbacks. Confirm passage, before/after, header and navigation controls respond to component width rather than only the browser viewport.
- [ ] **F3.2** Measure the actual component at 320, 360, 390, 768 and 1120 CSS-pixel widths, including a 390px card in a wide desktop host. Inspect long titles, URLs, quoted text, bibliography commands and both themes. No replacement of exact source text is permitted to make it fit.
- [ ] **F3.3** Render a fresh card using the new resource version and repeat inline, expanded and composer-overlay cases in ChatGPT. Test old cached cards through refresh/reopen; static alias availability alone does not prove that the host loaded the new bundle.

**Acceptance**

- [ ] **F3-A1** (engineering verification) Given 390px card within a desktop viewport wider than 1000px: Manuscript/evidence and before/after comparisons stack into a readable single column. The deployed two ~138px column defect is absent. Method: Actual browser DOM measurements and screenshot.
- [ ] **F3-A2** (engineering verification) Given 320px reflow and 200%/400% zoom cases: No horizontal scrolling or clipped prose/actions, except content with a legitimate two-dimensional requirement; all functions remain reachable. Method: Browser and accessibility walkthrough.
- [ ] **F3-A3** (engineering verification) Given Native expanded view with composer and keyboard focus: Focused controls and exact text remain visible, no interactive action is covered, and theme/safe-area changes do not reset a decision. Method: Native host walkthrough.

**Source references:** `src/chatgpt-review/styles.ts`, `src/chatgpt-review/entry.ts`, `src/chatgpt-review/ui-resource.ts`, `scripts/preview-chatgpt-review.mjs`, `scripts/build-chatgpt-ui.mjs`.

**Evidence:** Per-width panel dimensions, screenshots, host/display mode, served resource version/hash and observed cache behavior.

**Rollback:** Retain the corrected container layout if another release component must be rolled back; if an older bundle is restored, mark the narrow-card limitation and use expanded view as a temporary recovery, without claiming the fix remains shipped.

### F4: Make saving, resuming and receiving the deliverable dependable

**Owner:** Amir: save/resume/delivery behavior; Jad: presentation. **Estimate:** 1-2 focused hours (core implementation and targeted verification).

**Current status:** Save/export hotfix and recovery mechanisms exist; exact-release native acceptance pending

**Integration links, not start blockers:** R0.

Show Saved only after authoritative confirmation. Reopen the same saved native review. Keep explicit direct-download recovery after an incomplete host response, with original inputs and human decisions intact.

**Implementation**

- [ ] **F4.1** Preserve the reviewed save acknowledgment and version fences in owned-review.ts and the native service/store. Exercise delayed acknowledgment, duplicate clicks, out-of-order responses, storage failure and reconnect. A timeout remains uncertain until the saved version is re-read; retain the idempotency key for the exact original action only.
- [ ] **F4.2** Reuse host-bridge reopenReview and the existing panel/read path to obtain current state and fresh private UI capability. Do not call service.open to recover an existing review. After draft or supporting-paper changes, keep old decisions/history and block old suggestions and exports.
- [ ] **F4.3** Preserve the current trusted ChatGPT direct-download helper as the initial choice where available; generic MCP hosts remain native-first. Keep one attempt, respect refusal/cancellation, and offer only explicit retry/recovery. Verify expired/one-use tickets and current-source checks; never interpret generic isError as a specific cancellation reason.
- [ ] **F4.4** Retest actual original export failures and fresh cases using the existing manuscript-aware citation formatter. Include included preambles and LF/CRLF/CR endinput boundaries; retain any additional independently reproduced source-layout/template failure until fixed. Compile the downloaded ZIP as received, with no repair or package installation. First confirm the original fixture compiles in the declared toolchain, then compile the downloaded export under that same environment; distinguish an existing environment/package problem from an export regression.
- [ ] **F4.5** Verify native PDF HTML recommendations and plain TeX/Bib intake, including ChatGPT numeric duplicate names and missing dependencies. Keep recovery bindings explainable and byte-preserving, with ambiguous paths remaining needs-input. Retain first failures separately from retries.

**Acceptance**

- [ ] **F4-A1** (engineering verification) Given One Accept, one Reject and one Unresolved; close/reopen and server restart: The same saved review has the exact three decisions and current version; an unconfirmed save is never reported as successful. Method: Real PostgreSQL integration plus native actual-account exercise.
- [ ] **F4-A2** (engineering verification) Given Expired capability, reconnect and an old conversation card: Refresh/reopen obtains current state and fresh authority; neither a duplicate acceptance nor a new review is created. Method: Bridge/authority tests and native walkthrough.
- [ ] **F4-A3** (engineering verification) Given Supporting PDF replaced/removed/restored byte-identically: Old decisions and both active/saved downloads remain stale; history is retained and no old accepted patch is resurrected. Method: Store/authorization integration tests.
- [ ] **F4-A4** (engineering verification) Given Native delivery fails; user explicitly selects Direct download: Actual file bytes arrive and match the receipt; cancellation is respected and fallback use is recorded. Method: Native download plus on-disk artifact verification.
- [ ] **F4-A5** (engineering verification) Given Accepted TeX ZIP and PDF-mode report: Four first compiler commands pass unchanged for declared TeX fixtures; PDF HTML report has page anchors and decisions while original PDF hash is unchanged. Method: Actual artifact compile and HTML report check.

**Source references:** `src/chatgpt-review/client.ts`, `src/chatgpt-review/host-bridge.ts`, `src/chatgpt-review/service.ts`, `src/chatgpt-review/store.ts`, `src/chatgpt-review/downloads.ts`, `src/citation-projects/owned-review.ts`, `src/citation-projects/citation-template.ts`.

**Evidence:** Actual downloaded files and hashes, first compiler logs, decision/version before and after reopen, restart result, source invalidation cases and delivery fallback history.

**Rollback:** Revert only to a reader compatible with saved artifacts. Retain the 4e22c2f save/template corrections if reverting unrelated UI. Never roll back source-generation fences, restore old decisions as current, or delete saved reviews to make a run pass.

### F5: Move evidence preparation behind the current review task

**Owner:** Jad: source-management interface; preserve the existing backend. **Estimate:** 0.75-1.5 focused hours (core implementation and targeted verification).

**Current status:** Supporting-paper intake exists; portal hierarchy still leads with preparation

**Integration links, not start blockers:** F2.

Show the finding or next required step first. Keep meaningful source limitations visible, while putting optional metadata and technical extraction details into labelled disclosures.

**Implementation**

- [ ] **F5.1** Reorder review-view.ts so a manuscript title, current status/next action and findings precede the supporting-paper management section. If evidence is actually required to proceed, show one explicit Add a supporting paper action instead of the entire form.
- [ ] **F5.2** Use supporting-papers-view.ts to offer a searchable PDF and an existing bibliography identity first. If exactly one existing bibliography entry is suggested, still require explicit selection; do not independently attest its identity. Show author/year/DOI or versioned arXiv fields only for Enter paper details, preserving required validation.
- [ ] **F5.3** Before upload, disclose current size/page/text/OCR bounds and show actual extracted physical-page coverage afterward. Keep partial/unavailable, supplied identity and abstract-only warnings near the relevant evidence. Raw checksums and parser inventory can remain in technical details.
- [ ] **F5.4** Keep Add, Replace and Remove behind the existing snapshot/version/sourceGeneration fence. A presentation change cannot reuse an invalidated source or silently bind a PDF to a guessed bibliography entry. Preserve form values and provide actionable recovery after a failed request.

**Acceptance**

- [ ] **F5-A1** (engineering verification) Given Project already has usable evidence and findings: The user reaches current status and the first finding before the source-management form; can open source management in one labelled action. Method: Actual portal screen/keyboard walkthrough.
- [ ] **F5-A2** (engineering verification) Given Existing bibliography match versus a new paper: Existing match avoids redundant typing; new metadata remains explicit and validated; identity is labelled supplied rather than verified. Method: Supporting-paper API test plus UI walkthrough.
- [ ] **F5-A3** (engineering verification) Given Scanned, encrypted or over-limit PDF and Replace/Remove: The user sees the exact available text/limits and a workable recovery; old decisions/exports become stale whenever source generation changes. Method: Supporting-paper and ownership integration tests.

**Source references:** `src/chatgpt-review/client.ts`, `src/citation-projects/review-view.ts`, `src/citation-projects/supporting-papers-view.ts`, `src/citation-projects/supporting-papers.ts`.

**Evidence:** Before/after task order, field-entry and assistance counts, extraction-limit screenshots and invalidation receipts.

**Rollback:** Restore the form placement if necessary without reverting source lifecycle or identity validation. The current parser bounds remain unchanged.

### F6: Reduce the effort of inspecting a finding

**Owner:** Jad. **Estimate:** 1-2 focused hours (core implementation and targeted verification).

**Current status:** New reading hierarchy exists; approximately 2000px narrow-card path remains

**Integration links, not start blockers:** F3, F8.

Keep a concise explanation, exact manuscript claim, selected evidence quote and proposed edit in the primary reading path. Full inspected passages and technical provenance stay accessible. Keep one authoritative decision handler.

**Implementation**

- [ ] **F6.1** Refine finding() so the human issue title, decision state and a concise ChatGPT explanation lead into the exact claim, unique selected evidence quote and proposed edit. Preserve the full explanation/source text in accessible disclosures; never paraphrase a quote or hide a limitation that changes whether the evidence supports the claim.
- [ ] **F6.2** Add a clearly labelled Jump to proposed edit link beside the finding heading. Prefer a compact decision row in normal document flow. Only use a sticky row if actual inline/expanded host tests establish composer clearance; do not introduce duplicate independent Accept handlers.
- [ ] **F6.3** Route all decision controls through the existing exact finding/version/idempotency path. Preserve selected finding, expanded source context and scroll/focus through polling; keep explicit Undo and do not add automatic accept or automatic advance that could hide an unconfirmed save.
- [ ] **F6.4** Use the same short/long/unsupported/abstract fixtures as the review baseline. At 390x844, target the first short-fixture decision row within 1250 CSS pixels of component start and provide a one-activation jump to the edit. This is a proposed product target, not a WCAG threshold; reject the layout if comprehension or safe decisions worsen.

**Acceptance**

- [ ] **F6-A1** (engineering verification) Given Short baseline finding at 390x844: The short-fixture decision row is <=1250px from component start, meaningful limits remain visible, and the edit is reachable in one keyboard activation. An unmet target stays open until an explicitly reviewed alternative is tested; a written excuse is not a pass. Method: Real DOM measurement and screenshot.
- [ ] **F6-A2** (engineering verification) Given Long explanation, JATS/XML source or abstract-only evidence: Full exact text remains unchanged and accessible; critical support limits are visible before accepting; unsafe acceptance is still disabled. Method: Client behavior test plus manual evidence comparison.
- [ ] **F6-A3** (engineering verification) Given Polling update and decision failure while reading: Selected finding and disclosures stay stable; focus does not jump away; failure leaves the previous decision unchanged and offers an explicit retry. Method: Existing client failure/focus tests.
- [ ] **F6-A4** (research evidence) Given Target researchers inspect supported and unsupported examples: No increase in unsupported acceptance or source/decision misunderstanding; time and effort are recorded rather than inferred from shorter cards. Method: Formative user task.

**Source references:** `src/chatgpt-review/client.ts`, `src/chatgpt-review/styles.ts`, `src/chatgpt-review/presentation.ts`, `scripts/preview-chatgpt-review.mjs`.

**Evidence:** Measured component offsets, keyboard walkthrough, exact text comparison and participant comprehension/error notes.

**Rollback:** Restore the previous finding hierarchy if users lose context or make unsafe decisions. Preserve raw evidence, server eligibility, the new responsive layout and valid saved decisions.

### F7: Make projects and saved native reviews easy to find and resume

**Owner:** Amir: read-only listing and durable resume; Jad: project/resume interface. **Estimate:** 2-4 focused hours (core implementation and targeted verification).

**Current status:** Readable labels built; project navigation and native listing/resume still need implementation

**Integration links, not start blockers:** R0, F2, F4.

Reuse native persisted review records and their existing panel read. Add a bounded read-only summary/list path, not a second decision store or a replacement review engine. Keep native and legacy review namespaces separate.

**Implementation**

- [ ] **F7.1** Keep findingLabel() as the shared readable-label source. In portal renderProjects/loadDetail, show the selected project detail before the upload/list content and move focus to its heading after navigation. Surface updatedAt as Last changed and the current draft filename/format on detail; do not call it Last reviewed without review evidence.
- [ ] **F7.2** Extend ChatReviewStore with an owner-scoped list and add service.list plus strict chatListInput. Start with per-project, limit 10/max 20, stable saved_at/handle cursor, and matching memory/PostgreSQL implementations. Return only summary fields needed for selection, with source-current/stale qualification; avoid deserializing or sending complete review artifacts for every row. Bind the cursor to owner/project and a fingerprint of the bounded list of handles, versions, saved times and current project snapshot/source generation; if the list changes between pages, return a typed REVIEW_LIST_CHANGED and restart selection rather than silently omitting updated work. Use the exact rai-review-list@1 success/error schema and synthetic fixtures published beside this plan.
- [ ] **F7.3** Register a proposed read-only rai_review_list tool and a browser-authenticated GET /api/citation-projects/:projectId/chat-reviews through a new native http.ts module wired in app.ts. Return native handles as internal references, no UI capabilities or download tickets. Use existing owner/project lookup and cancellation bounds; stale or foreign records must not become current. Keep the existing rai-review-panel@1 and ReviewBridge contracts unchanged. The browser route returns the frozen success payload; MCP wraps the same payload as {status:"ok",result:payload}.
- [ ] **F7.4** Add Resume a saved review to the native intake only when a real host sendMessage route is available; ask ChatGPT to list owned saved reviews, let the researcher choose a labelled title/time when ambiguous, then call the existing rai_review_panel with the returned handle. Portal summaries use a truthful ChatGPT handoff and keep the legacy Saved reviews section explicitly distinct. Jad implements and tests this UI against the supplied fixtures immediately. A missing route on the old server must show honest unavailable/retry guidance, not a fake successful resume. No frontend import from a new Amir-owned module is required.
- [ ] **F7.5** Resume must call panel/read on the saved handle, never service.open/import. Preserve review version, decisions and assessed units across process restart. If sources changed, show history as stale and offer an explicit fresh review; do not silently clone or migrate decisions.
- [ ] **F7.6** Reuse the existing citation_chat_reviews owner/project index and stored metadata first. No data migration is assumed. If a measured query or missing metadata genuinely requires one, specify and review an additive migration separately; do not edit migration 0014.

**Acceptance**

- [ ] **F7-A1** (engineering verification) Given Many projects or repeated titles: Selecting a project brings its detail/next action into view and focus; duplicate titles remain distinguishable by current draft and saved time without exposing technical IDs as the user's task. Method: Portal browser/keyboard test.
- [ ] **F7-A2** (engineering verification) Given Fresh chat with a saved native review: A bounded list can find the owned review; choosing Resume returns the same handle/version/decisions and creates no new review row. Method: MCP/HTTP and real PostgreSQL integration.
- [ ] **F7-A3** (engineering verification) Given Multiple pages of saved summaries and another user's cursor/project: Stable-page traversal has no duplicates/omissions; interleaved writes yield an explicit list-changed refresh rather than an apparent complete list. No private text/capability/ticket or foreign-owner data is exposed. Method: Unit and authorization integration tests.
- [ ] **F7-A4** (engineering verification) Given Saved review after process restart, source change or project deletion: Current records resume intact; changed/deleted sources cannot yield current editable/exportable suggestions; legacy records stay readable through their original path. Method: Store/restart/source-fence integration.
- [ ] **F7-A5** (engineering verification) Given Old resource/client and existing project APIs: Existing panel schema, model-independent approval boundary and legacy endpoints keep their contracts. New summary namespace and discovery entries are versioned/documented. Method: Contract/resource/authority regression.

**Source references:** `src/chatgpt-review/client.ts`, `src/chatgpt-review/presentation.ts`, `src/chatgpt-review/service.ts`, `src/chatgpt-review/mcp.ts`, `src/chatgpt-review/workflow-contracts.ts`, `src/chatgpt-review/state.ts`, `src/chatgpt-review/store.ts`, `src/citation-projects/view.ts`, `src/citation-projects/http.ts`, `src/citation-projects/app.ts`, `src/db/schema/chatgpt-review.ts`.

**Proposed new files:** `src/chatgpt-review/http.ts`, `tests/unit/chatgpt-review-resume.test.ts`, `tests/integration/chatgpt-review-resume.test.ts`, `src/chatgpt-review/review-list-contracts.ts`.

**Evidence:** Summary schema and redacted payload examples, pagination/owner test results, database row count before/after Resume and preserved decisions after restart.

**Rollback:** Hide the new resume UI and disable new read-only routes/tool registration while preserving saved native records. Keep the existing panel(handle) path available. No destructive migration or decision-store conversion is part of this plan.

### F8: Separate reviewed text, researcher decisions and export readiness

**Owner:** Jad. **Estimate:** 0.25-0.5 focused hours (core implementation and targeted verification).

**Current status:** Required data exists; primary status wording needs improvement

**Integration links, not start blockers:** F2.

Derive status from existing authoritative progress, decision counts, saved state and export eligibility. A full text-inspection bar must never be labelled all citations verified.

**Implementation**

- [ ] **F8.1** Add a small pure presenter that computes three separate display groups: text inspected (assessed/total and scope), decisions (pending/accepted/rejected/unresolved), and available outputs (existing exports[].available/reason). Do not change approval or export eligibility in presentation code.
- [ ] **F8.2** Use explicit copy such as All available text inspected; 3 findings need your decision; 0 accepted edits. A partial source or selected-file import must retain its scope/coverage qualification even when all available units were assessed. Zero findings is not proof that citations are correct.
- [ ] **F8.3** Place save state and current-source qualification beside these summaries. Announce meaningful state changes politely, preserve focus, and suppress repetitive polling announcements. Reuse the same terms in portal review progress without conflating its legacy store with native saved reviews.

**Acceptance**

- [ ] **F8-A1** (engineering verification) Given 100% assessed with 3 pending findings: Primary status plainly shows that three decisions remain; no final completion/verification claim appears. Method: State-based presenter behavior test now; participant comprehension under X2.
- [ ] **F8-A2** (engineering verification) Given All decisions resolved but unsaved/stale/partial input: Status still exposes unsaved or source limits; stale export remains blocked by the service; unresolved decisions are not relabelled as accepted. Method: Presenter + authority regression.
- [ ] **F8-A3** (engineering verification) Given Incomplete sweep, zero findings or an accepted report-only PDF recommendation: Counts and output labels remain accurate for each case and cannot imply an edited PDF or complete literature coverage. Method: Behavior matrix and rendered UI review.

**Source references:** `src/chatgpt-review/client.ts`, `src/chatgpt-review/service.ts`, `src/chatgpt-review/contracts.ts`, `src/citation-projects/review-view.ts`.

**Proposed new files:** `src/chatgpt-review/progress-presentation.ts`.

**Evidence:** Rendered state matrix for reviewing/ready/partial/stale/save-failed plus five-participant completion comprehension results.

**Rollback:** Restore prior status layout while retaining explicit pending/saved/stale wording. Keep all authoritative counters and decision/export rules unchanged.

### X1: Finish accessibility and cross-surface regression checks

**Owner:** Jad: UI/accessibility; Amir: authority/persistence; Jiany: final native integration. **Estimate:** 1-2 focused hours (core implementation and targeted verification).

**Current status:** Some spot checks passed; full scoped manual checks still required

**Integration links, not start blockers:** F1, F2, F3, F4, F5, F6, F7, F8.

Use the existing semantic controls and actual browser/native-host walkthroughs. The pinned candidate has no Playwright dependency or test:browser script; do not present a nonexistent browser suite as evidence.

**Implementation**

- [ ] **X1.1** Walk the whole task with keyboard only and a screen reader, including upload labels, status, disclosures, finding navigation, unsupported Accept, saved/retry states, source links and Resume. Focus must remain visible and logical, with no traps or unexpected movement on polling.
- [ ] **X1.2** Check both themes, default and host-injected colors, 200%/400% zoom, text spacing, reduced motion and forced colors. Check normal text at 4.5:1, qualifying large text at 3:1 and applicable non-text contrast at 3:1. Keep 44px primary actions as the product target; WCAG 2.2 AA target size is 24px with documented exceptions, not universally 44px.
- [ ] **X1.3** Repeat the declared component/viewport and composer cases from F3/F6. Verify actual source-page link identity, keyboard activation and safe external-navigation failure. Keep exact quotes inert and reject unsafe/private URLs.
- [ ] **X1.4** Run focused behavior/security/integration suites affected by these changes, then the required complete verifier on the final pin. Retain manual screenshots/measurements and assistive-technology observations as separate evidence from automated checks.

**Acceptance**

- [ ] **X1-A1** (engineering verification) Given Keyboard/screen-reader walkthrough of all critical tasks: Each critical action has a usable name, role, visible focus and understandable status; no critical accessibility blocker remains in the declared environment. Method: Manual assistive-technology walkthrough.
- [ ] **X1-A2** (engineering verification) Given Theme, zoom, reflow and contrast matrix: All scoped criteria pass or remaining failures are named and block the applicable release claim; sampled contrast alone is not called full WCAG conformance. Method: Manual/measurement matrix.
- [ ] **X1-A3** (engineering verification) Given Final integrated SHA: Focused meaningful checks and full required verification/CI pass with no hidden skipped category. Method: Exact-SHA validation.

**Source references:** `src/chatgpt-review/client.ts`, `src/chatgpt-review/styles.ts`, `src/chatgpt-review/host-bridge.ts`, `src/chatgpt-review/entry.ts`, `src/citation-projects/view.ts`, `src/citation-projects/review-view.ts`, `src/citation-projects/supporting-papers-view.ts`.

**Evidence:** Environment-labelled a11y checklist, real screenshots/measurements, meaningful regression results and exact-SHA aggregate evidence.

**Rollback:** Revert the specific rendering change causing an accessibility regression and repeat its targeted checks. Retain version, source, ownership and persistence fences.

### X2: Validate real researcher usefulness and regrade

**Owner:** Separate researcher study after the engineering changes; outside today's two implementation issues. **Estimate:** 6-12 focused hours (separate researcher study).

**Current status:** Proposed; no participant or comparative results collected by this plan

**Integration links, not start blockers:** X1.

Collect human task outcomes and a complete-effort comparison separately from engineering evidence. Preserve the original 61/100 review; a higher score or ChatGPT advantage is not guaranteed by implementation.

**Implementation**

- [ ] **X2.1** Use about five target researchers, including new users, with one ordinary fresh account and representative permitted documents. Record help from the first instruction onward. Before upload ask each person what output they expect and where work will be saved; then run supported, unsupported and unresolved decisions, close/reopen and actual delivery.
- [ ] **X2.2** Record first-attempt completion, preparation time, time to first useful finding, total task time, assistance, manual repairs, valid accepted changes, unsafe suggestions, fallback delivery and remaining work. Collect task-ease/usefulness responses and an actual user-completed usability questionnaire. Keep AI-operated and physical-human decisions separately labelled. Separate ordinary author clarification from developer/experimenter coaching; count both in interaction time, but only the latter as external assistance.
- [ ] **X2.3** Compare RAi with competent ordinary ChatGPT using matched models/settings, permitted materials, output criteria and time budgets. Counterbalance task/order using comparable sections, retain first outputs/failures and count evidence preparation for both. If source access differs, report that limitation; do not tune on held-out evaluation material.
- [ ] **X2.4** Use an independent semantic assessor and predeclare what counts as a valid correction and usable deliverable. Proposed pilot decision gates: all participants understand input/output and save status from the product onboarding before upload, without experimenter coaching; at least 4/5 complete the declared core task unaided on their first attempt; no unsafe accepted patch or damaged final file. These are small-pilot decision targets, not population success estimates.
- [ ] **X2.5** Regrade the same ten dimensions only after the fixes and observed checks. For a comparative value claim, predeclare a useful benefit such as at least 20% lower median complete-task time with non-worse valid output, or clear documented user preference. Report raw counts and uncertainty; otherwise retain the conclusion that net value is unproven.

**Acceptance**

- [ ] **X2-A1** (research evidence) Given Completed physical-human pilot: Raw first-attempt task outcomes, assistance, satisfaction responses and actual delivered artifacts exist, with consented source privacy and explicit limits. Method: Researcher observation and records.
- [ ] **X2-A2** (research evidence) Given Matched ordinary ChatGPT comparison: Original outputs and effort accounting exist for both arms, quality is assessed against predeclared criteria, and limitations/order effects are reported. Method: Independent semantic evaluation.
- [ ] **X2-A3** (research evidence) Given Updated grade and release claim: Every changed grade cites new evidence; failed gates stay open and no subjective survey score is fabricated. Method: Evidence review and regrade.

**Source references:** research/evidence only.

**Evidence:** Sanitized participant/task records, survey responses, actual artifact checks, baseline comparison, raw first failures and a versioned regrade.

**Rollback:** If the UI is clearer but user outcomes do not improve, keep the engineering improvements and revise the usefulness claim. Use observed failures to select the next bounded change; do not expand into unrelated functionality.

## Verification commands (PowerShell)

### Prepare an isolated implementation branch from the verified current release base

```powershell
git fetch origin
git switch -c codex/ux-<owner-scope> origin/codex/ux-parallel-plan-20261204
```

The two assigned issues supply exact owner branch names and the immutable publication commit SHA. Use that SHA to freeze your start point; neither owner waits for the other issue or a main merge.

### Install and build

```powershell
pnpm install --frozen-lockfile
pnpm build:chatgpt-ui
pnpm typecheck
```

Node 24+ and pnpm 10.32.1. No paid inference.

### Native interaction/presentation failures

```powershell
$uxUnitFiles = @(
  'tests/unit/chatgpt-review-client.test.ts'
  'tests/unit/chatgpt-review-presentation.test.ts'
  'tests/unit/chatgpt-host-bridge.test.ts'
)
pnpm exec vitest run --project unit @uxUnitFiles
```

Extend for changed behaviors; do not add tests that merely mirror copy strings.

### Authority, resources and delivery

```powershell
$uxBoundaryFiles = @(
  'tests/e2e/chatgpt-review-authority.test.ts'
  'tests/e2e/chatgpt-review-ui.test.ts'
  'tests/security/chatgpt-ui-capabilities.test.ts'
  'tests/security/chatgpt-resource-transport.test.ts'
  'tests/security/chatgpt-downloads.test.ts'
)
pnpm exec vitest run --project e2e --project security @uxBoundaryFiles
```

Use actual changed contract expectations and new resource/catalog version; fixed old tool counts must be updated deliberately.

### Persistence, evidence and source fences

```powershell
$uxPersistenceFiles = @(
  'tests/integration/chatgpt-review-store.test.ts'
  'tests/integration/owned-review-journey.test.ts'
  'tests/integration/supporting-papers-http.test.ts'
)
pnpm exec vitest run --project integration @uxPersistenceFiles
```

Requires Docker with Linux containers and real PostgreSQL. Add the proposed resume integration suite after implementation.

### Final required validation

```powershell
$env:PYTHONUTF8 = '1'
pnpm format
pnpm verify
```

One frozen executable SHA, Docker/Linux containers and Python. Record failed/skipped stages exactly.

### Controlled visual preview

```powershell
node scripts/preview-chatgpt-review.mjs
python -m http.server 8874 --bind 127.0.0.1 `
  --directory .tools/native-review-design-preview
```

Serve only the generated synthetic directory. Use browser/manual inspection; no pnpm test:browser or Playwright suite exists at the pinned candidate.

## Release gates

- **G0 Baseline ready:** Canonical dependency stack and saved-state/resource compatibility documented; exact final SHA selected.
- **G1 Engineering ready:** All engineering acceptance parts of F1-F8 pass; final pnpm verify and required CI pass on one SHA; unresolved independent findings are addressed. Participant comprehension/outcome checks remain the separate X2 workstream.
- **G2 Native journey ready:** Ordinary ZIP, PDF and selected-source intake; evidence; saved decisions; restart/reconnect; actual downloads and old-card refresh are exercised on that exact native release.
- **G3 Assisted or independent pilot decision:** After core delivery, collect the separate physical-human pilot evidence before claiming independent researcher acceptance. Retain raw first attempts; the five-person study is not a prerequisite to implementing the fixes.
- **G4 Value claim supported:** Predeclared matched comparison supports the claimed benefit with quality and complete effort accounted for. Otherwise keep comparative value unproven.

## Cutover

- Implement on separate codex/ branches from the common published plan commit. Jad owns all client/styles/portal presentation files; Amir owns service/store/transport files. Compose the two disjoint PRs before final native validation.
- Preserve #187 -> #194 ancestry; #191 is already incorporated into #187. Submit both implementation PRs independently against codex/chatgpt-native-prototype. Required checks, resolved conversations and independent code-owner approval still govern final main integration.
- Submit useful checkpoints early within each owned workstream. The frozen wire contract and synthetic fixtures replace cross-owner coding dependencies; the remaining dependency links describe final integration checks.
- Freeze the final SHA, dependency lock, migration inventory and resource version. Run the mandatory full verifier after substantive composition, not after every copy tweak.
- Use the existing documented staging release process. Capture before/after deployment identity, resource hashes and relevant settings; do not add configuration, grants or schema changes unless the implementation actually requires and documents them.
- Perform read-only health/static checks and then the native acceptance matrix. Keep previously checked artifacts under their original SHA and retain first failures.
- Publish only the level of readiness demonstrated by the gates. A later product implementation task must carry out deployment under its actual authorization; this planning task performs no release.

## Rollback

- Before cutover, retain the previous deployment receipt, source archive, UI resource hashes and a read-only compatibility check for artifacts produced by the new candidate.
- If save acknowledgment, ownership, source fences, export bytes or current-state recovery regress, halt the release and restore a compatible runtime. Do not discard saved artifacts or reinterpret old decisions.
- For UI-only regressions, revert the scoped presentation change or hide the new resume entry while keeping valid saved records and authority checks.
- New migrations are not planned. If one becomes necessary, use an additive migration and retain readers compatible with existing/new records; no destructive down migration is assumed.
- Re-run the targeted failed case and the final required gates after a real fix; retain the first failure and do not present a retry as first-attempt success.

## Invariants

- Model proposals never create human approval; private app capabilities and download tickets stay out of model-visible payloads.
- Owner, snapshot, source-generation and expected-version checks remain authoritative on reads, decisions and downloads.
- Original source bytes/assets and valid references are preserved except for explicit accepted edits; stale work cannot be resurrected by identical source restoration.
- Exact manuscript and evidence quotes stay exact; absence of retrieved text is not contradiction, and quote matching does not prove semantic support.
- Polling, retry, resume or navigation never silently starts a new review or replays an acceptance.
- Existing extraction/size budgets and approved source/network scopes remain unchanged; new model/API spending is not part of this plan.

## Provenance

The current code and source-map links use `9dbeb54b58e1f93dcc0076fd077114f8cd942b23`. The UX baseline records the earlier inspected release/artifact pins. CI success, local previews, actual native tests and physical-human research remain separate evidence classes.

Prepared with Codex assistance.
