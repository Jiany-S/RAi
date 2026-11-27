# Paper-wide reference resolution (RC-16 / #91)

`resolveReferences(entries, {resolvers, cache}, options)` takes injected RC-09
resolvers and a cache. It contains no HTTP client, vendor SDK, database, model
call or TeX execution. The CLI composes Crossref, OpenAlex, Semantic Scholar and
arXiv; `--with-dblp` adds DBLP to both live and cache-only runs. The registry
also accepts an explicitly supplied DBLP adapter.

For each entry/index, DOI and arXiv ID lookups precede entry search. A corroborated
record stops further lookups at that index. Otherwise normalized title/author
search follows; inverted BibTeX author names become given-family phrases.
DBLP uses its case-sensitive literal title selector, so its query preserves title
case and punctuation (only whitespace is collapsed). Other indexes retain their
normalized queries. Matching remains normalized for every index. DBLP's exact
selector can miss title variants or unexpanded TeX; a miss is not proof of absence.
Confirmed matches rank before uncorroborated candidates. The original input is
not edited. Returned abstracts and metadata remain untrusted text.

Each entry retains its key and relative bibliography path, per-index state,
attempt/query, retrieval time, cache status, best record and RC-14 field results.
`found` means candidates were retrieved: inspect `match.classification` for
identity. A `no-match`, a search miss or an unavailable index is never a
fabrication verdict. Unsupported ID methods are inapplicable; malformed queries,
outages and local cache failures stay explicit and make the result partial.
One failing/throwing index does not discard other indexes or fail the paper.

The default lookup deadline is five minutes, with four entry workers. Both are
configurable within bounded limits. Deadlines include queueing and cache I/O;
cancellation also bounds noncooperating injected promises. Unattempted work after
expiry stays unreachable/timeout or cancelled. Counts distinguish cached queries
from resolver operations, which can each contain retries: `resolverCalls` is not
an HTTP request/token/cost count. Concurrent duplicate queries share one operation.

## CLI

```sh
# Cache-only inspection is the default; missing observations are explicit.
pnpm exec tsx src/cli/resolve-references.ts --project tests/unit/reference-check/fixtures/paper-a

# Explicit public-index metadata egress; no full manuscript or paid model call.
pnpm exec tsx src/cli/resolve-references.ts --project <folder> --live

# A rerun reuses every saved result. Explicitly refresh after an outage if needed.
pnpm exec tsx src/cli/resolve-references.ts --project <folder> --live --refresh
```

Optional flags: `--with-dblp`, `--cache-dir`, `--output`, `--timeout-ms`, `--concurrency`.
Exit codes: 0 complete, 2 partial, 1 static input/storage/configuration failure.
stdout contains only counts/status and the report path. The JSON report contains
untrusted bibliography metadata and provenance; it belongs under ignored `.tools/`.
Existing output files are never replaced. No `.env` is automatically loaded.
Live adapters read only their supported process-environment credentials.

Project loading scans inert UTF-8 `.bib` files, preserving BOM/newline bytes in
SHA-256 input hashes. It skips nested symlinks and `.git`/`.tools`/`node_modules`,
caps depth, scanned entries, bibliography count, file/total bytes and references,
and reports duplicate/malformed-source warnings. The parser's first-wins records
are retained, with duplicates making the CLI report partial. It does not traverse
TeX includes, run LaTeX, build PDFs, follow document URLs or modify sources.

## Persistent observations

The default cache is `.tools/reference-check/cache/<index>/<query-hash>.json`.
Each bounded UTF-8 envelope includes format version, namespace, index, query hash,
retrieval time and the full normalized result, including outages. Writes use a
unique temp file, sync and atomic rename. Credentials are not query inputs or
cache fields. Provider extensions (locations, versions, abstracts) are preserved.
Symlinked cache files/index folders and invalid/oversized/mismatched envelopes
are rejected. A broken cached query is not silently retried over the network;
other planned queries can still run in explicit live mode and the failure remains
visible. Cache errors never become `not-found`.

There is no silent TTL refresh: a second run uses saved observations, including
old outages. Their timestamps remain unchanged. Use `--refresh` deliberately.
The default namespace is `public-indexes-v1`; tests/replays can supply a distinct
namespace so simulated responses cannot be consumed as public-index observations.
The cache deduplicates concurrent queries within one run; it does not lock HTTP
requests across processes. Share one paced adapter instance per index/account.
OpenAlex's persistent budget directory is adjacent to the selected cache folder,
so processes sharing that path also coordinate reservations. Provider balances,
other machines and rotated keys still need account-level coordination.

## Evidence and remaining gates

30 new offline cases cover identifier/search order, misleading IDs, corroboration,
outage preservation, unsupported methods, restarts, refresh, namespaces, corrupt
and oversized caches, cancellation, deduplication, original-byte hashes, nested
symlinks, static CLI failures and output protection. The scoped `reference-check/resolve`
command additionally runs 10 inherited transport cases. DBLP integration replays
its recorded title/metadata fixtures through the actual adapter and disk cache;
a separate synthetic title mutation checks punctuation. Both failed as complete
`not-found` results before the fix. CLI tests cover the four- and five-index
cache-only registries. No network runs in tests.

On November 22, the original ten licensed development projects (11 bibliographies,
841 entries) were resolved against all five public indexes with one shared paced
adapter per index, four workers and a 300,000 ms per-paper deadline. No gold labels
were resolver inputs; no validation/held-out source or paid model was used.

Cells show **candidate-found rate (F/C/U)**: F is entries with any retrieved
candidate, C is entries whose best candidate RC-14 corroborates (match or
match-with-differences), and U is entries with unreachable status. Percentages
are F divided by the row's entry count. Neither F nor C is ground-truth recall.
Positive results may still be incomplete after an earlier failed attempt.

| Development paper | Entries | Crossref          | OpenAlex         | Semantic Scholar  | arXiv            | DBLP              | Replay cache-miss outcomes |
| ----------------- | ------: | ----------------- | ---------------- | ----------------- | ---------------- | ----------------- | -------------------------: |
| 2608.10602        |      77 | 97.4% (75/52/2)   | 90.9% (70/66/1)  | 68.8% (53/50/22)  | 55.8% (43/43/0)  | 36.4% (28/28/1)   |                          0 |
| 2608.12689        |      72 | 66.7% (48/25/24)  | 37.5% (27/26/39) | 47.2% (34/34/38)  | 43.1% (31/31/32) | 51.4% (37/28/23)  |                        121 |
| 2608.15054        |      86 | 96.5% (83/72/3)   | 0.0% (0/0/86)    | 69.8% (60/60/22)  | 54.7% (47/47/9)  | 16.3% (14/14/1)   |                         10 |
| 2608.18656        |     166 | 38.6% (64/25/102) | 9.0% (15/13/151) | 22.3% (37/25/117) | 1.2% (2/2/120)   | 12.0% (20/16/103) |                        494 |
| 2608.19857        |      55 | 94.5% (52/18/3)   | 7.3% (4/4/51)    | 45.5% (25/24/22)  | 54.5% (30/30/9)  | 43.6% (24/23/0)   |                          0 |
| 2608.28052        |      86 | 84.9% (73/46/12)  | 19.8% (17/17/69) | 64.0% (55/49/25)  | 36.0% (31/31/25) | 31.4% (27/27/12)  |                         63 |
| 2608.31046        |      49 | 98.0% (48/15/1)   | 2.0% (1/1/48)    | 81.6% (40/39/6)   | 53.1% (26/26/16) | 22.4% (11/10/0)   |                          3 |
| 2609.01188        |      90 | 73.3% (66/30/24)  | 3.3% (3/3/87)    | 54.4% (49/44/37)  | 28.9% (26/26/44) | 14.4% (13/13/23)  |                        119 |
| 2609.07780        |     102 | 54.9% (56/33/45)  | 15.7% (16/15/86) | 47.1% (48/47/51)  | 36.3% (37/37/51) | 41.2% (42/42/42)  |                        215 |
| 2609.09656        |      58 | 84.5% (49/39/9)   | 0.0% (0/0/58)    | 62.1% (36/32/20)  | 13.8% (8/8/31)   | 6.9% (4/4/9)      |                         49 |

All ten live reports were partial. Unreachable includes provider rate limits,
timeouts, local budget refusal and unfinished work at the paper deadline; it is
never index absence. The OpenAlex local ledger reached its USD 0.10 anonymous
daily search-reservation cap, then refused additional search dispatches while
still permitting free identifier lookups. The cap was shared across papers.

Every second run explicitly used cache-only mode with zero resolver/HTTP calls.
The final column counts entry/index outcomes reporting a cache miss: unfinished
queries remain unknown instead of being silently sent again. This is not a claim
that every planned query completed or was cached. Fully observed restart behavior
and preservation of timestamps are also covered by offline regression tests.

Full observations, original-byte input hashes, per-attempt retrieval times,
matcher results, partial-state reasons and dispatch status counts remain ignored
under .tools/reference-check/development-live-20261122 and live-cache-20261122.
These are original-source retrieval observations, not injected-paper coverage,
E1 absence confirmation, model quality or RC-31 end-to-end cost/latency evidence.

The dependency snapshot includes the corrected Crossref #117, BibTeX #118,
arXiv #125 and DBLP #126. The Semantic Scholar key was approved November 22
and configured only in the ignored local environment; authenticated ID/title
checks succeeded. Dependency review/merge and complete E1 confirmation remain
separate gates.

### Authenticated Semantic Scholar follow-up, November 22

After key approval, the same 841 original development entries received a
Semantic Scholar-only follow-up. Healthy anonymous observations were reused with
their original retrieval times; missing or unreachable queries were retried and
saved separately in the s2-authenticated-20261122-v1 namespace. The original
five-index reports and other indexes were preserved. No new OpenAlex search or
paid model call was made. One shared keyed adapter used a 1,250 ms dispatch
interval, two workers and a 600,000 ms per-paper deadline, with a 1,200-dispatch
operator ceiling. Different deadlines and cache reuse make this an operational
follow-up rather than a controlled estimate of the key's effect.

F/C/U retain the definitions above; incomplete includes positive outcomes with
an earlier unavailable attempt. Not-found means only the attempted query missed;
it does not establish publication absence.

| Development paper | Entries | Prior U | Follow-up F/C | Not found | Follow-up U | Incomplete | Replay misses |
| ----------------- | ------: | ------: | ------------- | --------: | ----------: | ---------: | ------------: |
| 2608.10602        |      77 |      22 | 65/62         |         8 |           4 |          6 |             0 |
| 2608.12689        |      72 |      38 | 67/65         |         1 |           4 |         13 |             0 |
| 2608.15054        |      86 |      22 | 78/78         |         5 |           3 |          3 |             0 |
| 2608.18656        |     166 |     117 | 112/86        |        39 |          15 |         22 |             0 |
| 2608.19857        |      55 |      22 | 40/39         |        13 |           2 |          3 |             0 |
| 2608.28052        |      86 |      25 | 73/67         |         9 |           4 |          6 |             0 |
| 2608.31046        |      49 |       6 | 43/42         |         5 |           1 |          1 |             0 |
| 2609.01188        |      90 |      37 | 73/66         |        11 |           6 |          6 |             0 |
| 2609.07780        |     102 |      51 | 74/68         |        18 |          10 |         14 |             0 |
| 2609.09656        |      58 |      20 | 51/46         |         4 |           3 |          3 |             0 |

Across all entries, Semantic Scholar candidate-found totals were 676,
corroborated candidates 619, not-found 113, unreachable
52 (previously 360), and incomplete 77
(previously 423). HTTP dispatches totaled 875:
278 HTTP 200, 74 HTTP 404, 520 HTTP 429.
The smallest observed dispatch gap was 1227.8 ms.
Some authenticated requests still returned 429; those failures stayed explicit.
3 dispatches had no recorded HTTP response.

This corpus run preceded scheduler hardening: every observed gap exceeded the
approved one-second boundary, while the smallest was below the configured
1,250 ms interval. The shared transport subsequently moved interval booking to
the fetch dispatch and adopted a monotonic elapsed clock, keeping wall time for
HTTP-date Retry-After. Offline regressions reproduce delayed admission and a
wall-clock jump. A subsequent authenticated ID/title/DOI smoke check found all
three records; its smallest observed gap was 1261.6 ms,
with one 429 recovered on retry. Its sanitized proof is in
semantic-scholar-authenticated-20261122/postfix-verification.json. The corpus
numbers above remain from the earlier follow-up.

All ten follow-up reports replayed in cache-only mode with zero resolver/HTTP
calls and 0 entry/index cache-miss outcomes. Source file hashes
match the original run. Full reports, source hashes and
retrieval times remain ignored under development-s2-authenticated-20261122 and
s2-authenticated-cache-20261122 within .tools/reference-check. Credentials and
request headers are excluded from reports. This improves retrieval evidence;
complete multi-index E1 confirmation and dependency review/merge remain open.

| Failure boundary                             | Result/evidence                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| One index fails or returns malformed records | Partial paper, explicit unreachable index; other evidence retained       |
| Unsupported identifier                       | Inapplicable attempt; a healthy entry search may still resolve it        |
| Cache miss/corruption/storage error          | Explicit local problem, never inferred index absence                     |
| Restart/replay                               | Original retrieval times retained; zero second-run resolver calls tested |
| Cancellation/deadline                        | No later lookup dispatch; unfinished results remain unknown              |
| Source link/size/duplicate/malformed input   | Bounded loading, warning or static failure; no TeX execution             |
