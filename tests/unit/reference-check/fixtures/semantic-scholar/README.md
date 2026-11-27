# Recorded Semantic Scholar Graph API metadata

Captured anonymously on November 22, 2026 from the official Graph API. The four
`.response` files preserve unmodified HTTP response body bytes; the extension
avoids formatting them as authored JSON. `.gitattributes` prevents newline
conversion. `captures.json` records exact URLs, UTC capture times, statuses,
selected headers, byte lengths and SHA-256 values, checked by the replay tests.

| Body                  | HTTP | Request                                              |
| --------------------- | ---: | ---------------------------------------------------- |
| id.response           |  200 | paper/ARXIV:1706.03762                               |
| title.response        |  200 | paper/search/match, Attention Is All You Need        |
| missing.response      |  404 | paper/search/match, synthetic query in captures.json |
| rate-limited.response |  429 | paper/search/match, Attention Is All You Need        |

Captures request only title, authors, year, venue, publicationVenue,
publicationTypes, externalIds and publicationDate. No abstract, full paper,
credentials or private data is included. The production adapter also optionally
requests an abstract; this metadata-only capture intentionally omits that field.
Replay verifies the adapter accepts the recorded baseline fields with an unknown
abstract, without inventing or reconstructing a provider response.

Requests were sequential with at least 1.1 seconds between dispatches. Natural
429s were retained, with backoff and a separate quiet interval; no burst or
artificial rate-limit induction was used. The initial missing-DOI probe returned
only 429s. The separately documented synthetic-title query eventually returned
the actual 404 saved here. A miss is the API's response at capture time, not a
proof of universal nonexistence. The rate-limit replay reuses one captured 429
body for three simulated attempts; it does not claim three separate captures.

Source/attribution: [Semantic Scholar Graph API](https://www.semanticscholar.org/product/api)
by Ai2, under its [API terms](https://www.semanticscholar.org/product/api/license).
The positive example is public bibliographic metadata for
[Attention Is All You Need](https://www.semanticscholar.org/paper/204e3073870fae3d05bcbc2f6a8e263d9b72e776).
No model call, held-out input or retrieval-quality evaluation is represented.
