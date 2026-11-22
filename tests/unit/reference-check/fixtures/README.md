# Resolver engineering fixtures

These are not benchmark labels or manuscript sources. Tests never make network
or model calls.

`openalex-record.json` was captured anonymously November 15, 2026 from
`https://api.openalex.org/works/doi:10.48550/arXiv.1706.03762` (HTTP 200).
It retains only required bibliographic fields, author display names and location
URLs/version/source names. OpenAlex metadata is CC0. No abstract or source paper
is committed. This well-known 2017 paper is outside the new benchmark corpus.

Semantic Scholar examples in `semantic-scholar.test.ts` remain explicitly
synthetic success/fault envelopes. The separate `semantic-scholar/` directory
contains actual anonymous November 22 ID/title successes, a title-match 404 and
a naturally occurring 429, with unmodified response bytes and checked hashes.
Its README distinguishes the metadata-only capture from the adapter's optional
abstract field. No model or network call runs during replay tests.
