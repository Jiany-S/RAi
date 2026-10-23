# Researcher discovery — S2-02 / #23

The provider implements the reviewed [Sprint 2 contract](sprint-2.md). It is a bounded
retrieval component, not a recommendation strategy, contact lookup or identity registry.
No migration, email transport, model invocation or external-write tool is introduced.

## API and integration

Import schemas/types from `src/connectors/researchers.ts`, live construction from
`src/connectors/openalex/researcher-provider.ts`, and fixture construction from
`src/connectors/openalex/researcher-offline.ts`.

```ts
const budget = new ResearcherBudget(10, {
  asOf: run.asOf, // frozen UTC ISO date
  since: run.earliestPublicationDate, // optional; defaults to five years before asOf
  gate: ledger.httpGate(), // application-supplied central attempt/spend ledger
});
const context = { signal, deadlineAt: run.deadlineAtMs, budget };
const query = buildResearcherQuery(ownedProject, {
  keywordIndexes: action.keywordIndexes,
  methodIndexes: action.methodIndexes,
});
const discovery = await provider.searchAuthors(context, { query, limit: 10 });
const inspected = await provider.getAuthor(context, { authorId });
const works = await provider.listAuthorWorks(context, {
  authorId,
  since: budget.since,
  asOf: budget.asOf,
  limit: 5,
});
```

Create one budget per run and share it across all methods. Core must authenticate and
load the owned profile before building the query. Model actions supply strict fact indexes,
never a query string. The frozen query object has runtime provenance: cloned/serialized
objects, arbitrary strings and extra selection fields are rejected before dispatch. Query
text uses only selected keyword/method **text**, never provenance fields, title, aims,
context, email, prior-contact records or generated prose. Normalization reuses Radar's
term normalizer and caps the resulting query at 200 characters.

`searchAuthors` searches `/works?search=…` and extracts authorships. OpenAlex's author
search searches names, so topic terms must not be sent to that endpoint. The official
[search documentation](https://help.openalex.org/api/searching/) describes this distinction.
Discovery returns at most ten distinct canonical author IDs across the run; inspection
requires a previously discovered ID and reserves one of three candidate slots even when
its request fails. Works require a successfully inspected ID and admit at most five
distinct works per candidate across the run. Repeated IDs/normalized DOIs are deduplicated.

The injected gate is structurally compatible with the provisional Scout `HttpGate`:

```ts
interface ResearcherHttpGate {
  reserve(purpose: 'request' | 'page' | 'retry'): {
    id: number;
    purpose: 'request' | 'page' | 'retry';
    timeoutMs: number;
  } | null;
  settle(
    ticket: ResearcherHttpTicket,
    settlement: {
      outcome: 'success' | 'failure' | 'cancelled';
      billedMicroUsd?: number;
    },
  ): void;
  remaining(): number;
}
```

The provider reserves once immediately before each actual request, including retries and
pages. Core must **not** count a provider invocation as an additional HTTP attempt.
The local ten-attempt ceiling is a safety check, not a second spend reservation. The
central gate owns combined/model/spend limits and operator pricing. Every granted ticket
is settled in `finally`; absent measured cost stays absent, so unknown usage does not
release a conservative central reservation. A refused gate or local ceiling throws
`ResearcherBudgetError` (`code: BUDGET_EXHAUSTED`), never successful partial output.
Core can inspect its central ledger's refusal to distinguish deadline/rate/spend failures.
Until #22/#25 extends shared errors, explicitly preserve this exported error code rather
than mapping it through the old `safeError` vocabulary.

Each method reports `mode`, `evidence`, `retrieval`, `attempts` and existing per-call
`usage`. Search adds `researchers`; inspection adds `researcher`; works add `authorId`,
existing `Paper` wrappers (`paper`, `authorIds`, optional exact `publicationDate` and
`authorOrcids`), a `publicationDates` map, updated `identity` and `expertise`. Core must
apply those latter assessments to its candidate; works do not mutate earlier returned
objects. Each response includes the evidence required by its identity, affiliation and
expertise references, including earlier fetched evidence when reused. Store the evidence
union by ID for run audit. Attempt snapshots remain available after thrown failures.

The absolute context deadline never restarts. Each fetch plus streamed JSON read shares
a timeout of `min(5000, configured request timeout, remaining run time, ticket timeout)`.
Cancellation also bounds noncooperative injected transports. Redirects are rejected;
provider URLs/cursors never become arbitrary fetch targets. Bodies are capped at 2 MB,
collections are bounded and strict inputs reject extra keys. Default retrieval is one page;
explicitly configured pagination shares the same gate. Backoff respects valid Retry-After
without shortening it. Per-method retries are capped at five by the existing usage DTO;
the run's HTTP-attempt limit remains ten. Partial retrieval retains warnings; cancellation,
timeouts and exhausted budgets always throw.

## Evidence and uncertainty

- IDs canonicalize to `https://openalex.org/A…`; names never merge different IDs. ORCIDs
  retain their hyphenated form after checksum validation. A name/ID, citation count or
  affiliation alone never supports identity.
- A fetched profile initially remains `unverified`. Agreement of canonical ID and valid
  ORCID across the profile and an accepted authored work can yield `supported`, explicitly
  same-provider corroboration rather than independent verification. Distinct same-name
  candidates remain `ambiguous`, even with consistent different ORCIDs; conflicting ORCIDs
  for one ID or author/work mismatches remain `conflicting` across refetches.
- Affiliation `observedOn` is the retrieval date, not employment recency. The original
  affiliation `years` remain separate; absence stays unknown. An evidence ID resolves to
  its source. Never use a recent fetch to turn historical affiliation years into current
  employment. No contact details or correspondence are inferred.
- Exact publication dates and source dates remain exact. Missing dates stay absent and
  cannot prove recency. Future/out-of-window records are excluded and warned about; they
  cannot establish identity support. A known year strictly outside the window also
  excludes a year-only record; boundary-year dates remain unknown. Core owns stale-evidence
  escalation policy.
- Expertise is an **untrusted publication-topic signal** backed by a fetched accepted
  authorship and the fetched work's topic metadata. Author profile topic lists/counts are
  unused. It is not an independently verified capability or inferred fit assessment.
- `Evidence` distinguishes retrieved claims from identity assessments. Source reference,
  optional locator/source date, observation time and a deterministic SHA-256 content hash
  identify what supports each claim. Provider text remains `UntrustedText`, including
  display names, affiliation names, expertise topics and claim prose. No model explanation
  is promoted to a source. Hashes identify content; they are not anonymization.

## Provisional PR #30 integration differences

The provider DTOs own the #23 contract. PR #30's local types were inspected before
implementation and must be reconciled by #24 rather than silently dropping provenance:

| Provisional #24 assumption                          | Required adaptation                                                                                          |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Slash-free `authorIdSchema`                         | Accept canonical OpenAlex URL author IDs and their work relationship keys.                                   |
| Search `authors`, inspection `author`               | Consume `researchers` / `researcher` (or a narrow named adapter).                                            |
| Free string query and gate in each input            | Core builds `ResearcherQuery` from owned-profile indexes; share one budget with the central gate in context. |
| `ToolContext` has only `signal`                     | Supply absolute deadline and a frozen-date budget session.                                                   |
| Works lack explicit `asOf`                          | Bind `asOf` to the run; provider rejects a reset or earlier-than-configured `since`.                         |
| Affiliation `observedOn` alone                      | Preserve original years/source evidence; fetch time does not establish freshness.                            |
| Expertise topic is plain text                       | Consume `UntrustedText`; keep publication-topic scope and evidence IDs.                                      |
| Works have no evidence/assessment payload           | Accumulate fetched evidence and apply returned identity/expertise assessments.                               |
| Same-name candidates with different ORCIDs conflict | Keep distinct people ambiguous; conflicts require inconsistent evidence for the same ID.                     |
| Provider invocation equals request                  | Reserve/settle through the actual per-request gate, including failed requests/pages/retries.                 |

No Scout, shared schema, persistence, package script or existing paper/Radar file is changed
by #23. Integration, central pricing, ranking, model decisions and durable records remain
the owners' #22/#24/#25 work.

## Reproduction and acceptance

Run from the repository root with Node 24 and the locked install:

```powershell
pnpm exec tsx src/connectors/openalex/researcher-cli.ts --offline
pnpm exec tsx src/connectors/openalex/researcher-cli.ts --live evals/fixtures/researchers-public-profile.json 0 0 1
pnpm exec vitest run --project unit --project security --project failures --project e2e tests/unit/researchers.test.ts tests/security/researchers.test.ts tests/failures/researchers.test.ts tests/e2e/researchers-cli.test.ts tests/unit/openalex.test.ts tests/failures/openalex.test.ts --maxWorkers 1
pnpm typecheck
pnpm lint
```

For live CLI: arguments are an explicit local Project Profile JSON path, selected keyword
indexes, selected method indexes (comma separated; `-` selects none), and `1..3` authors.
Only selected public terms leave the process. This standalone CLI uses **anonymous access
only**, does not load `.env` or read a key, disables retries/pagination and reserves at most
seven logical/real attempts. It cannot debit a paid account. The maximum anonymous usage
allocation is conservatively $0.007 at the rates verified on **2026-10-22**, while measured
usage remains unknown if absent. Official [authentication](https://help.openalex.org/api/authentication/)
documents anonymous access and first-page limits; [example costs](https://help.openalex.org/access/example-costs/)
lists $0.001/search, $0.0001/filter and free singleton lookups. Reverify those bounds before
changing access mode; application paid calls require the central operator pricing manifest.
Exit 0 means complete retrieval, 2 means warned partial retrieval, 1 is a sanitized typed
failure with consumed-attempt counts. The synthetic offline example intentionally exits 2:
it contains missing dates and an out-of-window work, rather than hiding incompleteness.

| Reviewed #23 requirement                                               | Executable evidence                                                                                                                                                        |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All three methods, explicit modes, existing Paper/source/usage reuse   | Unit offline chain, live transport mocks, CLI fixture chain and existing OpenAlex regressions.                                                                             |
| Shared attempt gate, failed/page/retry accounting, ten-attempt ceiling | Failure tests assert reservation precedes dispatch, cross-method exhaustion and settlement outcomes.                                                                       |
| Ten authors / three investigated / five works per candidate            | Failure tests across repeated calls, including failed inspections and sixth-work rejection.                                                                                |
| Cancellation and 5 s/remaining-time bounds                             | Pre-cancelled/expired contexts, noncooperative fetch, stalled body and shorter central ticket tests.                                                                       |
| Exact public-query privacy and malicious free-text attempt             | Security test asserts complete URL and UTF-8 query bytes with distinct private/unselected sentinels; forged/serialized queries and expanded actions fail before transport. |
| Canonical identities, ORCID, dated source affiliations                 | Canonical/unsafe ID cases, ORCID checksum cases, original historical years plus fresh observation date.                                                                    |
| Ambiguity/conflict/unknown remain explicit                             | Same-name distinct people, mismatching ORCIDs/bylines, refetch conflicts and missing-identity tests.                                                                       |
| Source/hash-linked resolvable evidence, untrusted expertise            | Unit evidence-resolution/hash tests and injected title/topic security cases.                                                                                               |
| Exact dates, missing dates, ID/DOI deduplication                       | Fixture duplicate representations, missing date/year-only work and excluded future-work tests.                                                                             |
| Faults, bounded output, no silent fallback                             | Malformed/oversized JSON/UTF-8, outage, Retry-After, repeated cursor, one-page and partial-page failure tests.                                                             |

The committed fixtures are author-written synthetic **development** data, including reused
example ORCIDs attached to invented people. They establish engineering behavior only; they
are not real identity assertions, independent annotations or evidence of recommendation quality.

Executed **2026-10-22** on Node **24.15.0**: typecheck, focused ESLint and formatting
passed. The command above passed **147 tests in six files** (83 new researcher tests,
64 existing OpenAlex regressions). The offline CLI passed its process-level checks with
seven logical attempts, zero network requests and the expected partial exit 2. `git diff
--check` passed. Tool entry points were invoked directly through the locked `node_modules`
because the shell's `npx --offline pnpm@10.32.1` cache entry was unavailable; no install,
dependency mutation, actual credential file or database was used.

The first anonymous live CLI probe failed with sanitized `PROVIDER_UNAVAILABLE` after
one consumed attempt; an isolated diagnostic identified local sandbox `EACCES`. After
approved network escalation, the same CLI/profile successfully retrieved one author and
five works in **three HTTP attempts**, without retries, pagination, key, `.env`, account
or payment. The frozen UTC `asOf` was **2026-10-21** (the local Beirut date was October 22).
The final result was honestly labeled **partial**, with `INCOMPLETE_METADATA`; the
researcher remained **unverified**, rather than treating retrieval as identity proof.

Fetched author: [Kangkang Zhao / A5100911674](https://openalex.org/A5100911674).
The returned exact publication dates were:

| Work                                            | Provider publication date |
| ----------------------------------------------- | ------------------------- |
| [W7208816214](https://openalex.org/W7208816214) | 2026-09-01                |
| [W7162301786](https://openalex.org/W7162301786) | 2026-05-25                |
| [W7156110577](https://openalex.org/W7156110577) | 2026-04-27                |
| [W7125949471](https://openalex.org/W7125949471) | 2026-01-28                |
| [W4416594721](https://openalex.org/W4416594721) | 2025-11-24                |

The CLI retained source/hash-linked evidence for those records. These are provider
metadata observations at probe time, not independent person/publication verification.
The fixed anonymous allocation ceiling stayed $0.007 (actual three-call conservative
upper bound $0.003); missing measured cost fields stayed unknown. Sanitized local CLI
output was retained outside Git; the initial failure is recorded rather than omitted.
