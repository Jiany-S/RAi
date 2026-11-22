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

On November 16, the ten licensed development sources selected by corpus revision
`dbd755e` were fetched and read as inert data. There were 11 bibliographies,
841 effective entries and no parser/project warnings. All archives and per-file
hash records remain ignored locally. No held-out source, label or gold manifest
was opened. A separate, explicitly **synthetic outage replay** exercised all 841
entries across four fake index interfaces. Every paper retained partial/unknown
outcomes and each second run made zero resolver calls. Replay cache namespace and
directory are separate from real index observations. This is engineering evidence,
not a live found-rate table, index coverage, or benchmark/model quality result.

| Development paper | Bibliography entries | Second replay resolver calls |
| ----------------- | -------------------: | ---------------------------: |
| 2608.10602        |                   77 |                            0 |
| 2608.12689        |                   72 |                            0 |
| 2608.15054        |                   86 |                            0 |
| 2608.18656        |                  166 |                            0 |
| 2608.19857        |                   55 |                            0 |
| 2608.28052        |                   86 |                            0 |
| 2608.31046        |                   49 |                            0 |
| 2609.01188        |                   90 |                            0 |
| 2609.07780        |                  102 |                            0 |
| 2609.09656        |                   58 |                            0 |

Draft acceptance remains open for the real ten-paper per-index found-rate table,
Semantic Scholar key/provider acceptance, E1 confirmation and dependency review.
The November 22 dependency snapshot includes the Crossref cooldown fix from
#117 and BibTeX comment-separator fix from #118, plus the DBLP adapter from #126.
No downstream E1 absence claim is made.

| Failure boundary                             | Result/evidence                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| One index fails or returns malformed records | Partial paper, explicit unreachable index; other evidence retained       |
| Unsupported identifier                       | Inapplicable attempt; a healthy entry search may still resolve it        |
| Cache miss/corruption/storage error          | Explicit local problem, never inferred index absence                     |
| Restart/replay                               | Original retrieval times retained; zero second-run resolver calls tested |
| Cancellation/deadline                        | No later lookup dispatch; unfinished results remain unknown              |
| Source link/size/duplicate/malformed input   | Bounded loading, warning or static failure; no TeX execution             |
