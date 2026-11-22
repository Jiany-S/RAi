# RC-09 resolver and Crossref boundary

`../resolver.ts` is the vendor-neutral contract for RC-10/12/13/14. It does not
depend on a database, HTTP framework, model SDK or evaluation schema. Metadata
is untrusted candidate evidence. `found` does not assert identity, correctness
or fabrication; matching belongs to RC-14.

```ts
const resolver = createCrossrefResolver({ contactEmail: '' });
const result = await resolver.lookupById(
  { doi: '10.1038/nphys1170' },
  { signal },
);
```

Reuse one instance per configuration. ID and bibliographic lookups return
`found` records, `not-found`, or `unreachable` with a static reason. Optional
metadata stays null/empty when unknown. Crossref cannot resolve arXiv-only IDs;
that is `unreachable / unsupported-id`, never evidence of a missing publication.
The arXiv connector will implement the same interface. Coverage consumers **must
branch on reason**: `invalid-input` and `unsupported-id` are inapplicable lookups,
not index outages or evidence of missing papers. Keeping the existing three states
avoids a breaking change to the stacked connector/matcher implementations.
Search returns at most five ranked candidates without selecting a match. Individual
unusable records (including title-less journal issues) are skipped without losing
valid siblings. A valid search with no usable candidates returns `not-found`; this
does not establish absence from the index. An invalid search envelope and invalid
single-DOI metadata remain `unreachable / invalid-response`. Explicit DOI HTTP 404
also returns `not-found`.

`ResolvedRecord.abstract` is additive/optional (`string | null`); it remains
untrusted provider text, possibly JATS/HTML, not rendered markup. Crossref supplies
it when present, otherwise null. Year falls back from `published` to `issued`, and
DOIs accept `doi:` as well as DOI URLs. Display authors remain flattened strings;
they do not preserve given/family boundaries for ambiguous multi-word surnames.
RC-14 must not treat that display representation as structured family-name proof.

Public spacing is 200 ms for all requests, additionally 1 s between searches,
with concurrency one. A configured contact email enables 100 ms / 334 ms and
concurrency three. Each retry passes the same gates. There are at most three
attempts, 10 seconds per attempt including response consumption, and 30 seconds
for the active lookup/retries/backoff starting **after admission and initial
pacing**. Queue/admission waits have a separate five-minute bound and honor caller
cancellation. At most 256 callers may be outstanding (enough for the benchmark's
150 cited entries); additional callers receive `busy` and must retry or batch.
Every spacing gate rechecks the clock after sleep, including early timers.
JSON responses are capped at 1 MiB.
429/5xx retry with bounded backoff and Retry-After; excessive waits fail visibly.
The cooldown is shared by every caller of the instance, including polite-pool
callers, and survives excessive-delay or final-attempt returns. Later calls wait
behind it within their admission budget; separate instances need coordination.
Cancelled queued requests never dispatch. Redirects are disabled, origin is fixed,
IDs are encoded path components, and raw provider errors/body text are not returned.
The email is deliberately sent to Crossref through mailto/User-Agent; no default
personal address or API key is supplied or logged.

Limits follow #84 and the official [Crossref guidance](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/).
Lower service limits may still result in rate-limited outcomes. Tests use captured
public metadata plus explicitly synthetic fault responses; no live calls or model
inference run in tests. This slice does not perform benchmark acquisition/scoring.
