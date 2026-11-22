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
Synthetic success/fault cases remain explicitly labeled. November 22 recordings
add actual anonymous ID/title successes, a title-match 404 and a naturally
occurring 429. Unmodified metadata-only body bytes, requests, timestamps and
hashes are in the semantic-scholar fixture directory; replay tests check hashes
and never contact the service. No abstract/full paper is committed.

The owner-approved free key application was submitted on November 22, and the
[official key form](https://www.semanticscholar.org/product/api) confirmed receipt
with a backlog notice. Key issuance is pending. The November 15 target was
missed and is not backdated. Live original-development retrieval observations
are reported in #133; they are not benchmark quality or E1 absence evidence.

API contracts: [official Graph API](https://api.semanticscholar.org/api-docs/graph).
