# Parallel ownership and shared contract

Native source base: `9dbeb54b58e1f93dcc0076fd077114f8cd942b23`. Target: Today, 4 December 2026, end of day Asia/Beirut. Deliver reviewable checkpoints early; no claim of completion without the stated checks.

Both owners start from the published plan commit. It includes the native source, the detailed plan and the fixtures. Neither issue depends on the other for implementation or local verification. Open separate PRs against `codex/chatgpt-native-prototype`; do not branch from old `main` or from the other person's feature branch.

## One owner per file

### Amir (@AmzBG)

Saved-review listing/resume, persistence, connection and download behavior; existing source/export regression checks.

- `src/chatgpt-review/service.ts`
- `src/chatgpt-review/state.ts`
- `src/chatgpt-review/store.ts`
- `src/chatgpt-review/workflow-contracts.ts`
- `src/chatgpt-review/mcp.ts`
- `src/chatgpt-review/downloads.ts`
- `src/chatgpt-review/host-bridge.ts`
- `src/chatgpt-review/entry.ts`
- `src/chatgpt-review/source-layout.ts`
- `src/citation-projects/app.ts`
- `src/citation-projects/citation-template.ts`
- `src/chatgpt-review/http.ts`
- `src/chatgpt-review/review-list-contracts.ts`
- `tests/unit/chatgpt-host-bridge.test.ts`
- `tests/unit/chatgpt-source-layout-boundaries.test.ts`
- `tests/unit/owned-citation-template.test.ts`
- `tests/e2e/chatgpt-review-authority.test.ts`
- `tests/integration/chatgpt-review-store.test.ts`
- `tests/security/chatgpt-ui-capabilities.test.ts`
- `tests/security/chatgpt-downloads.test.ts`
- `tests/security/chatgpt-resource-transport.test.ts`
- `tests/unit/chatgpt-review-resume.test.ts`
- `tests/e2e/chatgpt-review-resume.test.ts`
- `tests/integration/chatgpt-review-resume.test.ts`
- `docs/evidence/chatgpt-ux-amir-20261204.md`
- `docs/evidence/chatgpt-ux-amir-20261204.json`

- `src/citation-projects/http.ts`
- `src/citation-projects/review-http.ts`
- `src/citation-projects/owned-review.ts`
- `src/citation-projects/supporting-papers.ts`
- `tests/integration/supporting-papers-http.test.ts`
- `tests/integration/owned-review-journey.test.ts`

### Jad (@Jadjnm)

All researcher-facing layout, copy, onboarding, source preparation, compact findings, status, navigation/resume affordances, and accessibility.

- `src/chatgpt-review/client.ts`
- `src/chatgpt-review/styles.ts`
- `src/chatgpt-review/presentation.ts`
- `src/citation-projects/view.ts`
- `src/citation-projects/review-view.ts`
- `src/citation-projects/supporting-papers-view.ts`
- `src/chatgpt-review/progress-presentation.ts`
- `src/citation-projects/review-output-copy.ts`
- `scripts/preview-chatgpt-review.mjs`
- `tests/unit/chatgpt-review-client.test.ts`
- `tests/unit/chatgpt-review-presentation.test.ts`
- `tests/unit/citation-project-view.test.ts`
- `tests/e2e/chatgpt-review-ui.test.ts`
- `tests/e2e/citation-project-interface.test.ts`
- `tests/unit/chatgpt-ux-presentation.test.ts`
- `tests/helpers/chatgpt-ux-ui-fixtures.ts`
- `docs/evidence/chatgpt-ux-jad-20261204.md`
- `docs/evidence/chatgpt-ux-jad-20261204.json`

### Jiany: final integration only

Compose the two independent PRs; perform one final UI resource/cache-version bump if needed; consolidate shared docs; verify the real native journey and manage required review/release gates.

- `src/chatgpt-review/ui-resource.ts`
- `docs/api-contracts.md`
- `docs/failure-matrix.md`
- `docs/threat-model.md`
- `docs/delivery-plan.md`
- `docs/chatgpt-ui-team-handoff.md`

- `scripts/validate.mjs`
- `scripts/build-chatgpt-ui.mjs`

### Frozen during parallel implementation

- `src/chatgpt-review/contracts.ts`
- `package.json`
- `pnpm-lock.yaml`
- `src/db/migrations/**`
- `docs/plans/chatgpt-ux-20261204/**`

- `src/citation-projects/contracts.ts`
- `src/db/schema/chatgpt-review.ts`

Read/run any existing tests, but change only your owned files. Add backend-only modules/tests under Amir's names and UI-only modules/tests under Jad's names. A genuine cross-boundary contract change must be explicit; do not silently rewrite the peer's files. The existing panel schema and bridge interface are sufficient for these tasks.

## All eight findings have an owner

| Finding | Jad                                                                           | Amir / integration                                                               |
| ------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| F1      | Jad: canonical intake, next action, truthful reconnect instructions.          | Amir: preserve existing bridge/auth recovery and saved-review continuity.        |
| F2      | Jad: consistent PDF/HTML/ZIP and persistence expectations.                    | Amir: preserve actual format and accepted-only export guarantees.                |
| F3      | Jad: responsive card, themes, composer clearance and keyboard checks.         | Jiany: final resource/cache verification after composition.                      |
| F4      | Jad: clear saved/error/retry states using existing bridge contracts.          | Amir: authoritative save/reopen/download and original export regressions.        |
| F5      | Jad: findings before source forms, minimal metadata, visible evidence limits. | Amir: retain existing owner/source-generation constraints and invalidation.      |
| F6      | Jad: concise reading path, exact passages, jump to edit and stable focus.     | Amir: retain acceptance eligibility and exact-version action handling.           |
| F7      | Jad: project navigation, Resume button and portal summary against fixtures.   | Amir: read-only native list API/MCP, durable same-handle resume.                 |
| F8      | Jad: separate inspection, decisions, save status and output readiness.        | Amir: keep existing authoritative panel fields and export eligibility unchanged. |

## Frozen read-only wire contract

`GET /api/citation-projects/:projectId/chat-reviews?limit=10&after=<opaque-cursor>` returns [rai-review-list@1](review-list-response.schema.json). `rai_review_list({projectId, limit?, after?})` returns the same payload wrapped as `{status:"ok", result:payload}`. Limit defaults to 10 and is capped at 20.

The project summary has `id`, `title`, `activeSnapshotId` (nullable) and `sourceGeneration`. Each saved-review summary has only `handle`, `version`, `savedAt`, `manuscript:{name,format}` and `sourceStatus:"current"|"stale"`. The root also has `nextCursor`. No manuscript passages, complete saved artifacts, UI capabilities or download tickets appear in this list.

| HTTP | Static error code            | UI behavior                                                                                                      |
| ---- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 401  | `UNAUTHORIZED`               | Reconnect/sign in through the correct surface; preserve context.                                                 |
| 404  | `REVIEW_NOT_FOUND`           | Unavailable/foreign project is not disclosed. An old server missing this route gets honest unavailable guidance. |
| 409  | `REVIEW_LIST_CHANGED`        | Refresh list before choosing; do not silently omit updated records.                                              |
| 503  | `REVIEW_STORAGE_UNAVAILABLE` | Keep saved state and offer explicit retry.                                                                       |

The cursor is owner/project/current-source bound and checks the bounded list fingerprint. Interleaved writes invalidate it explicitly. Every selected handle is reauthorized on the existing panel/read path. Listing status is advisory, not permission to accept or export.

## Resume behavior: no new panel contract

Native intake uses the existing `ReviewBridge.sendMessage` when available to ask ChatGPT to list owned projects/reviews and show the chosen saved review. Show a normal title/date choice if ambiguous. Do not ask the researcher to calculate an ID. The host calls the existing `rai_review_panel` with the internal handle; a Resume action must not call `open` or `import`. Retain version, assessed units and decisions. Source changes keep history stale and block old decisions/exports.

The portal reads the proposed browser endpoint using the existing signed-in session and displays summaries via text-safe DOM. It does not become a second native decision editor. Jad tests success/empty/stale/changed/unavailable fixtures now, without waiting for the endpoint to be implemented.

## Independent testing and delivery

- Both implementation branches start from the same published plan commit containing the native source and synthetic fixtures. Neither issue is a start dependency of the other.
- Jad uses the checked-in JSON fixtures and existing ReviewBridge.sendMessage; no import from an Amir-owned new TypeScript module is needed to compile or test UI work.
- Amir implements the frozen read-only wire contract and tests it through service/MCP/HTTP using existing owner authorization. No frontend change is needed to compile or test his work.
- The existing rai-review-panel@1 and ReviewBridge interfaces remain unchanged. New list schemas belong to Amir; UI copy/progress helpers belong to Jad.
- Production and test files each have one owner. Use separate evidence receipts; do not both edit shared docs or resource-version files.
- Combined native release verification happens after composition under Jiany. It is an integration gate, not a reason to wait before implementing or submitting either PR.

Both PRs include focused passing checks and exact skipped/blocked checks, their own evidence receipt, and a reproducible preview/API test. Required code-owner review still applies; do not self-approve. The broad physical-human study is separate from today's engineering work. Final native/cache/export verification occurs after composition, with the actual release pin and authorized account.

Prepared with Codex assistance.
