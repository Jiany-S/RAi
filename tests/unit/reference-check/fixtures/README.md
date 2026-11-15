# Resolver engineering fixtures

These are not benchmark labels or manuscript sources. Tests never make network
or model calls.

`openalex-record.json` was captured anonymously November 15, 2026 from
`https://api.openalex.org/works/doi:10.48550/arXiv.1706.03762` (HTTP 200).
It retains only required bibliographic fields, author display names and location
URLs/version/source names. OpenAlex metadata is CC0. No abstract or source paper
is committed. This well-known 2017 paper is outside the new benchmark corpus.

Semantic Scholar success responses in `semantic-scholar.test.ts` are explicitly
synthetic examples of the official Graph API shape. Two anonymous probes of
`paper/ARXIV:1706.03762` returned 429; no live success or key application is claimed.
404/429/5xx/malformed response tests use synthetic fault injections.

