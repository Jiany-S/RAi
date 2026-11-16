# OpenAlex reference resolver (RC-12 / #87)

`createOpenAlexResolver()` implements RC-09 from PR #117. DOI and native OpenAlex
ID singleton lookups are free; `lookupByEntry` uses `filter=title.search:` and
returns at most five candidates. `lookupByOpenAlexId` is an additional explicit
method because the shared interface only names DOI and arXiv IDs. An arXiv-only
lookup is unsupported here; other indexes can resolve it. Found candidates are
untrusted evidence, not identity or fabrication verdicts.

Resolver records additionally retain all returned locations and their versions,
venue, work type, arXiv ID inferred only from arxiv.org locations, retraction
status and a reconstructed abstract when available. No linked location is
fetched. Missing optional metadata stays unknown. The legacy PaperProvider and
strict workflow `paperSchema` remain unchanged.

The resolver transport adapts `provider.ts`'s bounded fetch/read/Retry-After
algorithm into a reusable boundary also used by Semantic Scholar: three attempts,
5 s per attempt, 30 s including queueing, 2 MB payloads, 64 outstanding callers,
fixed origin, no redirects, and static error reasons. OpenAlex requests are at
least 100 ms apart. Cancellation also bounds noncooperating transports and reads.
No raw provider error, response body or key is logged or included in errors.

`OPENALEX_API_KEY` is read from the environment and sent only in the authorization
header. The local budget is USD 0.10/day without a key or USD 1/day with one,
resetting at midnight UTC. Every title-search dispatch reserves USD 0.001,
including failed attempts and retries. Exhaustion returns `unreachable` with
`rate-limited`, preserving the shared RC-09 reason union; `budget()` identifies
local exhaustion. Singletons remain available. A lower `dailyBudgetUsd` is allowed.

Reuse one instance per account/process so rate and spend state are shared.
This in-memory counter cannot account for another process, website usage, or a
restart; a manual multi-process run must coordinate/persist the account budget.
It is not a provider account spending limit. No benchmark runs are installed.

November 16 update: the default store now persists reservations in
`.tools/reference-check/openalex-budget/`. A credential fingerprint selects the
file; no API key is written. Atomic file locks coordinate concurrent instances
and processes using that directory, and an atomic synced write reserves each
search before dispatch. Restarting the process preserves spend. `budgetDirectory`
selects a shared path; injected `createMemoryOpenAlexBudget()` is an explicit
ephemeral alternative for tests. `budget()` is the last observed reservation
snapshot, not a live provider balance; `available:false` distinguishes unavailable
local accounting. Corrupt state, reversed dates, lock/storage failure or exhausted
allowance blocks searches with `unreachable/rate-limited`; free IDs still work.
An unreleased lock is never automatically stolen: an operator must establish
that its writer stopped before removing it. Different directories, rotated keys,
other machines and provider website usage still require account-level coordination.

The transport also retains Retry-After cooldown across subsequent calls and
rechecks the clock after early timers. Those rules apply to Semantic Scholar too.

Offline evidence: `pnpm exec vitest run --project unit reference-check/openalex`
and `reference-check/resolver-http`. Fixtures include captured public OpenAlex
metadata; failures are synthetic. Existing OpenAlex tests run unchanged.

API and price evidence checked November 15, 2026:
[singletons](https://help.openalex.org/api/get-single-entities/),
[search](https://help.openalex.org/api/searching/),
[locations](https://help.openalex.org/data/works/attributes/),
[daily budget](https://help.openalex.org/access/pricing/).
The requested title.search filter is deprecated but still documented as supported.
