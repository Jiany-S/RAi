# Semantic Scholar reference resolver (RC-13 / #88)

`createSemanticScholarResolver()` implements RC-09 from PR #117. It supports
`paper/DOI:<doi>`, `paper/ARXIV:<id>` and the single-best `paper/search/match`
title endpoint. Fields include authors, year, venue/publicationVenue,
publicationTypes, externalIds, publicationDate and abstract. Returned metadata
is untrusted evidence. Publication venue wins over the generic venue when given.
Missing fields remain unknown; a successful candidate is not a confirmed match.

One shared instance sends at most one request/second, including retries, with or
without a key. `SEMANTIC_SCHOLAR_API_KEY` comes only from the environment and is
sent in `x-api-key` to the fixed HTTPS origin. There are no redirects or arbitrary
URL fetches. The shared resolver transport has bounded queueing, response size,
timeouts, cancellation and Retry-After. Three failed 429 attempts return
`unreachable/rate-limited`; only a 404 or valid empty result means `not-found`.
No key or raw provider error is returned or logged.

Run offline tests with
`pnpm exec vitest run --project unit reference-check/semantic-scholar`.
Success fixtures are explicitly synthetic Graph API envelopes, and failure
responses are synthetic fault injection. Anonymous public probing on November 15
returned HTTP 429 twice; successful live acceptance is not claimed. A real key
application and captured successful/404 fixtures remain outstanding. The account
owner must submit accurate contact and use-case details through the
[official key form](https://www.semanticscholar.org/product/api).
No application was submitted or approval fabricated by this work.

API contracts: [official Graph API](https://api.semanticscholar.org/api-docs/graph).
