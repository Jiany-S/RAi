# OpenAlex paper retrieval — issue #4

Amir/AmzBG's focused provider contribution, based on platform PR #9 (`a80d992`). This supplies papers
for Jad's Radar assignment (#6). Ranking and REST/MCP composition remain separate teammate work.
The platform cancellation finding from review of PR #9 is not changed by this provider contribution.

## Interface and integration

```ts
import { createOpenAlexProvider } from '../connectors/openalex/provider.js';

const provider = createOpenAlexProvider();
const result = await provider.search(context, {
  query: 'cell segmentation microscopy',
  limit: 10,
});
```

`PaperProvider` is defined in `src/connectors/papers.ts`; live and offline providers implement the same
interface. It takes the caller's AbortSignal and a validated query (1–200 trimmed characters) and limit
(1–50, default 10). Query construction from an owned profile belongs to Radar; the provider never reads
private projects or chooses tools. Do not send unnecessary private profile text to a public search API.

The result contains `papers` using Jiany's unchanged `paperSchema`; `mode`; `status` complete/partial;
static warning codes; `publicationDates` keyed by canonical paper ID; shared `usage`; and retrieval
request/page/latency/duplicate/invalid/incomplete counters. Shared usage can be copied into Radar's
output. Radar must handle partial results deliberately rather than discard warnings. A complete result
means the requested limit was satisfied or available pages ended without faults, not exhaustive search.

No migration, shared DTO modification, new dependency, global singleton or automatic provider binding
is added. Exact ISO publication dates are retained in the provider envelope because the existing Paper
DTO exposes only year. A valid date supplies the year; disagreement with publication_year is flagged.
Paper/source links identify the canonical OpenAlex work. DOI is a separate normalized DOI URL.
Submitted source claims and retrieved metadata are not independent verification of research claims.

## Normalization and offline mode

IDs normalize to `https://openalex.org/W…`; records without a usable ID/title are omitted and counted.
Valid author names preserve order; absent metadata is left absent. Bad optional values are omitted and
counted as INCOMPLETE_METADATA. Titles/abstracts retain the shared `trust: untrusted` tag.
Abstract reconstruction requires a contiguous, conflict-free position sequence, bounded to 10,000
words and 100,000 characters. Missing or unusable abstracts are never fabricated.

`createOfflinePaperProvider({ id, recordedAt, works })` normalizes a supplied fixture candidate set.
It does not execute a live search or pretend to rank/filter by query relevance. A fixed timestamp,
zero network requests and fixed zero duration make replay deterministic. Provenance has kind fixture
and the fixture ID; it never claims live retrieval. The bundled synthetic IDs/authors/text are invented
test data and their OpenAlex-looking IDs are not real/verifiable papers. The first valid occurrence of
each canonical ID wins in both providers; deduplication is per retrieval, not durable database ingestion.

## Limits and failure behavior

Live defaults: three pages (maximum five), two retries (maximum five across the entire search), five
seconds per request including body consumption, ten seconds total (maximum thirty), two seconds maximum
retry delay, and two MB per response. Requests use a fixed HTTPS endpoint, selected fields and cursor
paging. Redirects are refused, preventing credentials from following an unexpected destination.

429 and HTTP 500/502/503/504 receive bounded retries. Network faults and per-request timeout are also
retryable. Retry-After seconds/HTTP dates are honored; a wait exceeding the remaining time or maximum
delay is refused rather than shortened. Missing/invalid Retry-After uses exponential 250 ms backoff.
Permanent HTTP errors and malformed response envelopes are not retried. Repeated cursors fail safely.

Before usable evidence exists, faults throw sanitized ApplicationError codes. After usable evidence,
provider/page faults return explicit partial evidence with RATE_LIMITED, PROVIDER_UNAVAILABLE,
OUTPUT_INVALID or PAGE_LIMIT. Invalid rows/metadata also make status partial. Cancellation and the
total deadline always throw OPERATION_CANCELLED/OPERATION_TIMEOUT, including during fetch, body read
or backoff; no new request starts after cancellation. Error bodies/raw exceptions are not returned/logged.

Actual elapsed latency and retries are measured. `costUsd` is summed only when all successful responses
supply measured `meta.cost_usd` and no response was lost. Unknown cost/tokens stay absent; no model-token
usage is invented. The connector emits no raw query, URL, key, paper or exception logs. The explicit CLI
prints authorized public/fixture results to stdout, not operational logs.

## Commands and API policy

```sh
pnpm papers:offline "cell segmentation microscopy" 3
pnpm papers:live "cell segmentation microscopy" 3
# After build, the equivalent compiled live command:
node dist/connectors/openalex/cli.js --live "cell segmentation microscopy" 3
```

Run from the repository root. Exit codes: 0 complete, 2 partial (inspect warnings), 1 error.
Offline needs no credential, network or database. Live never silently switches to fixtures.
Optional `OPENALEX_API_KEY` is supplied through the process environment or an explicit provider option;
the CLI does not automatically load .env. Keys go in the Authorization header, never the URL/results.

Policy checked 11 October 2026: OpenAlex currently permits basic anonymous access; a free API key raises
the daily budget. Its supported per_page maximum is 100; this client uses at most 50. These details may
change; 401/403/409 fail explicitly, and 429 follows the bounded policy above. Sources:
[authentication](https://help.openalex.org/api/authentication/),
[paging](https://help.openalex.org/api/paging/),
[work attributes](https://help.openalex.org/data/works/attributes/),
[errors](https://help.openalex.org/api/errors/).

Rechecked 15 October 2026: anonymous cursor retrieval supports only the first page; following
next_cursor needs a free API key. Bearer-header authentication remains supported. A missing key on
later pages fails through the existing explicit partial/error path. Review corrections additionally
reject DOI controls and invalid response UTF-8 and keep overflowing total costs unknown.
See [contribution review](amir-code-review.md) for reproduction and current validation evidence.

## Acceptance evidence — 11 October 2026

| Requirement from #4                              | Evidence                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------ |
| Shared paper DTOs and provider interface         | Paper/usage schemas reused unchanged; live/offline PaperProvider               |
| IDs, titles, authors, dates, DOI/URLs, abstracts | Normalization tests including missing/malformed metadata and hostile text      |
| Deterministic credential-free offline fixtures   | Same interface, fixture provenance, stable replay and CLI output tests         |
| Deduplication and bounded pagination             | Canonical-ID duplicate tests, cursor encoding/cycle and page-budget tests      |
| 429, faults, retry/deadline/cancellation budgets | Actual connector with controlled transport/body tests; no CI network           |
| Usage/mode/degradation honesty                   | Explicit warnings/counters; known/unknown cost tests; no implicit fallback     |
| Actual scientific-paper live retrieval           | Executed native-fetch CLI, three source-backed papers, details below           |
| Own identity and focused PR                      | Feature branch uses AmzBG Git/GitHub identity; targets pending platform branch |

`npx --yes pnpm@10.32.1 verify` passed on Node v24.15.0 / pnpm 10.32.1: typecheck, ESLint, Prettier,
84 default tests (50 new provider checks plus 34 existing), seven real PostgreSQL integration tests,
four synthetic parity cases and build. 91 tests total. The original synthetic evaluation is unchanged
and does not measure paper relevance. The isolated Windows checkout uses LF for Prettier; no global Git
setting was changed. This is local evidence; GitHub CI must be read separately for the pushed commit.

Live run at 20:29 Beirut (17:29 UTC), query `cell segmentation microscopy`, limit 3, no API key:
complete, no warnings, one request/page, zero retries, about 3.59 seconds. API-reported cost: $0.001.
This is metered OpenAlex usage reported by the response, not a claim of a paid-account charge.

| Retrieved ID/link                               | DOI                                                                            | Publication date |
| ----------------------------------------------- | ------------------------------------------------------------------------------ | ---------------- |
| [W2158453778](https://openalex.org/W2158453778) | [10.1002/cyto.a.21079](https://doi.org/10.1002/cyto.a.21079)                   | 2011-06-14       |
| [W2141122227](https://openalex.org/W2141122227) | [10.1093/bioinformatics/btu302](https://doi.org/10.1093/bioinformatics/btu302) | 2014-05-21       |
| [W2522761331](https://openalex.org/W2522761331) | [10.1007/978-3-319-46976-8_3](https://doi.org/10.1007/978-3-319-46976-8_3)     | 2016-01-01       |

Two records had reconstructed abstracts; the third remained without an abstract. This live check proves
retrieval/normalization and source preservation, not relevance ranking, scientific correctness, provider
fault resilience in production, or held-out quality. Full Radar/REST/MCP composition remains pending.

Implementation and tests were developed with Codex assistance. Apply the course's current disclosure
requirements before submission; no course-specific disclosure form was supplied.
