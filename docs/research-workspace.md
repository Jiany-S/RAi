# Browser workspace and reviewed project memory

October 30 integration update: the [delivery integration](s3-delivery-integration.md)
adds the OIDC/database backend, owned deletion, source uploads, current memory
authority and opt-in queue status. Read that runbook for runtime flags and remaining
release gates; the fixture/proposal sections below describe the original slice.

Implementation slices for #46/#47 and Jad's #48/#49 contributions. The independent
browser/domain/repository code is present; the P0 issues remain open for shared
foundation integration and real staged acceptance. See [ADR-0010](adr/ADR-0010-research-workspace-boundaries.md).

## Run the explicit local fixture

With Node 24+ and pnpm 10.32.1:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm demo:workspace
```

Open `http://127.0.0.1:4317/workspace`. Choose synthetic Alice or Bob explicitly.
The server binds only loopback, reads no `.env`, performs no provider/model requests,
and keeps fictional data only in process memory. It is not installed by `pnpm start`,
production composition or a staging configuration flag. Do not enter private source
content or credentials into this fixture. It refuses a review credential in its environment.

Try Connections → connect the simulated Drive → Projects → open project → select
research notes → extract suggestions → accept/reject → search reviewed memory →
run a workflow. Source content includes a hostile HTML example to demonstrate text-safe
rendering. Scout display acknowledgment and ratings are explicit separate actions;
fixture feedback never creates a verified outcome. Disconnect makes derived context
unavailable and prevents workflow execution until it is reviewed/resolved.

The fixture's connection, sync and workflow outcomes are simulations (`durable: false`),
not live connectors, pg-boss execution, scientific results or real human approval.
The production workflow bridge reuses existing Platform operations with offline Radar,
deterministic Scout and explicitly authorized EML/offline-template drafting by default.
It has no send/proof-issuance or paid-inference path. The ChatGPT page reports its
unverified setup state instead of inventing a deployed endpoint or successful OAuth flow.

## Implemented boundaries

- Responsive project workspace, valid manual profile creation/editing, explicit fixture
  deletion, connection lifecycle controls, source allowlisting, fact review, lexical search,
  workflow output/evidence display, feedback and sync-state UI. Keyboard/mobile paths
  and separate browser contexts are exercised by browser automation.
- Strict source envelope and proposal/review schemas. Supported plain text, Markdown
  and unexecuted TeX section text are bounded to 131,072 characters; extraction returns
  at most 30 facts from explicit aims/methods/keywords/context structure. Fact text is
  bounded to 4,000 characters, keywords to 100. Unsupported formats are not silently parsed.
- Source IDs/revision/epoch/hash/line locators and extraction version accompany suggestions.
  Extraction never accepts facts. The current extractor produces quoted source claims
  with no model usage; inference is a separate classification reserved in the contract.
- Reject/accept decisions are content-bound and idempotent. Unchanged rejected content
  stays rejected after re-extraction. Changed source proposals become superseded; stale
  profile/source review returns a conflict rather than overwriting current accepted facts.
- A parameterized PostgreSQL repository performs profile/proposal/decision changes in one
  transaction, with owner-scoped predicates, composite project ownership, bounded reads,
  statement/lock deadlines and rollback. The selected-source adapter must lock current
  authority in that transaction and cannot perform a provider request while holding it.
- Lexical retrieval uses owned accepted candidates from PostgreSQL, then checks current
  source selection/revision/epoch/hash and availability. Unavailable material is excluded.
  Workflow guards refuse accepted context whose source became unavailable. Historical
  review records remain separate from current usability under the pending retention policy.
- Same-origin server API with authoritative route IDs, strict body DTOs, session expiry,
  CSRF/Origin validation, sanitized typed errors, no-store responses and a 60-second request
  ceiling. Client-side cancellation/account-generation checks and immediate private-state
  clearing prevent stale-response rendering after navigation/logout.

## Production installation gates

| Boundary          | Integration still required                                                                                                                                        | Owner / dependency                                             |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Sessions          | Managed identity, account lifecycle, Secure server cookie, CSRF/session implementation and real login/logout                                                      | Jiany #40                                                      |
| Connections       | Safe lifecycle/consent DTOs, protected credentials and current revocation epoch                                                                                   | Jiany #41                                                      |
| Documents         | Real permitted Drive and eligible Overleaf selection/versions/normalization and a locked source-authority adapter                                                 | Amir #43/#44                                                   |
| Storage           | Integrate the schema proposal with generated migration/snapshot/journal and shared source/account foreign keys, retention and lock order; upgrade/fresh-DB checks | Jiany, proposal in `docs/proposals/project-memory-storage.sql` |
| Project deletion  | Confirm retention/cascade semantics and install the real owned deletion service; current existing Platform has no project-delete operation                        | Jiany/Jad #46/#49                                              |
| Context lifecycle | Bind source invalidation and rechecks to actual provider/worker authority, current workflow dispatch/commit and deletion/retention policy                         | Jad/Amir/Jiany #47/#48                                         |
| Synchronization   | Bind the UI to real consent, job/cursor state and pg-boss controls; simulated timestamps are not operational evidence                                             | Jiany #48                                                      |
| Hosted acceptance | HTTPS serving, two approved users, eligible source accounts, real browser journey and authenticated ChatGPT MCP guide/tool call                                   | Shared #42/#49                                                 |

No migration number is reserved and no existing applied SQL/snapshot/journal is changed.
The proposal is applied only inside disposable integration tests. Real-source authority
must include account status, connection scope/epoch, selected project association and
current document revision; source ownership must not be trusted from browser-submitted
document objects. Install the route registrar only after the adapters and agreed policy
are available. The existing governance gate still blocks private-source collection until
consent/retention/backup/model-egress requirements are resolved.

## Validation

```sh
pnpm format
pnpm verify
pnpm exec playwright install chromium
pnpm test:browser
pnpm demo:rehearsal
```

Ordinary CI runs the existing suites and compiled rehearsal, then installs Chromium
and runs the browser journeys. Browser tests start a fresh fixture server; they never
reuse an existing server or invoke live integrations. Artifacts are ignored under
`results/`. Unit cases cover extraction, idempotency, ownership, stale/source conflicts,
rollback, retrieval exclusion, cancellation, session/CSRF and safe failures. Disposable
PostgreSQL cases cover atomic review, concurrent decisions, reconnect and revoked sources.
The fixture authority table is test-only and does not substitute for Amir/Jiany's adapter.

Record actual results, failed attempts and skipped checks in the PR. Passing these
checks establishes controlled engineering behavior, not real provider access or a
completed hosted P0 journey. Frozen benchmark data, prompts, rubrics and final evaluation
commands are unchanged. Implementation was AI-assisted; actual course disclosure rules apply.
