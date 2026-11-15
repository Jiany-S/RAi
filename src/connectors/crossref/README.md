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
The arXiv connector will implement the same interface. Search returns at most
five ranked candidates without selecting a match. Only explicit DOI HTTP 404 or
a valid empty search establishes `not-found` for this index at this observation.

Public spacing is 200 ms for all requests, additionally 1 s between searches,
with concurrency one. A configured contact email enables 100 ms / 334 ms and
concurrency three. Each retry passes the same gates. There are at most three
attempts, 10 seconds per attempt including response consumption, 30 seconds
including queue/backoff, 64 outstanding callers and 1 MiB per JSON response.
429/5xx retry with bounded backoff and Retry-After; excessive waits fail visibly.
Cancelled queued requests never dispatch. Redirects are disabled, origin is fixed,
IDs are encoded path components, and raw provider errors/body text are not returned.
The email is deliberately sent to Crossref through mailto/User-Agent; no default
personal address or API key is supplied or logged.

Limits follow #84 and the official [Crossref guidance](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/).
Lower service limits may still result in rate-limited outcomes. Tests use captured
public metadata plus explicitly synthetic fault responses; no live calls or model
inference run in tests. This slice does not perform benchmark acquisition/scoring.
