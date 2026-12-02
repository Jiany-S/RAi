# arXiv candidate resolver (RC-10 / #85)

`createArxivResolver({ fetch?, now?, sleep? })` implements the RC-09 interface.
Reuse one instance across the paper's lookups. There are no keys, document uploads,
new dependencies, model calls or match/fabrication decisions. The fixed endpoint is
`https://export.arxiv.org/api/query`; redirects are forbidden.

`lookupById({ arxivId }, { signal? })` accepts modern and old archive IDs, optional
positive version suffixes, `arXiv:` prefixes and arxiv.org abstract/PDF URLs. It
sets `id_list` and requests one result. DOI-only input is `unreachable` with reason
`unsupported-id`, not missing-paper evidence or an index outage.

`lookupByEntry({ title?, authors?, year?, venue? }, { signal? })` sends literal
quoted `ti:`/`au:` clauses, at most three author alternatives, and at most five
candidates. Quotes/backslashes in terms cannot escape into query operators. Year
and venue are accepted as reference metadata but do not filter retrieval. Matching
and year/version comparisons belong downstream, not to this connector.

Records include normalized title/authors, the first-publication year, DOI,
base arXiv ID, journal reference/venue, primary category, abstract, published and
updated timestamps, observed version, source URL and retrieval time. Unknown
optional metadata stays null/empty. Returned metadata is untrusted inert text.

## Version-history boundary

Atom identifies the returned article/version; it does not enumerate the complete
revision history. `version` is the suffix observed in its entry ID, or null if
absent. `versions` contains only observed version metadata; an unversioned entry
does not invent a version. `versionHistoryComplete` is explicitly false, even
when a specific version was requested. No dates or unobserved revisions are
inferred and no extra history requests are hidden in a lookup. The full-history
interpretation of #85 remains an explicit peer-review question before closure.

## Failure and resource boundaries

A well-formed empty Atom result is `not-found`. HTTP 404 for the API endpoint,
network failure, API error entries and malformed XML/metadata are unavailable
outcomes, never evidence of paper absence. Reasons are static and omit provider
body/error text. Invalid inputs never dispatch. No result is a quality judgment.

Requests are serialized through body consumption. Every dispatch/retry passes a
three-second gate that rechecks early timers. Retry-After cooldown also applies
to later callers. HTTP 429/5xx may retry up to three total attempts; waits over
ten seconds return visibly instead of holding the active request. Queue admission
has a ten-minute bound, then a fresh 30-second active budget, with ten seconds per
attempt including body consumption. All waits honor caller cancellation, including
noncooperating injected transports. The queue admits at most 256 outstanding
callers; further callers receive `busy` and must batch or retry. No automatic
network-error retry occurs.

Bodies are capped at 2 MiB and decoded as strict UTF-8. The restricted Atom reader
resolves namespaces, balances elements, handles standard/numeric entities and
CDATA, and rejects DTDs, external entities and processing instructions. XML limits:
32 nesting levels, 20,000 elements, 32 attributes per element and 16 KiB tag text.
This is not a general-purpose XML parser. A malformed entry fails the response
explicitly rather than silently manufacturing an empty search.

The rate limit applies across all processes/machines under an operator's control.
This instance coordinates its own callers only; concurrent instances, the corpus
harvester or other tools need shared operator-side coordination. Do not run them
in parallel against arXiv. This slice adds no database/distributed scheduler.

## Evidence and review gates

Tests replay four exact public metadata captures: modern ID, old-style ID,
title/author search and valid-format unknown ID. Provenance and SHA-256 hashes are
in the fixture README. Error/timeout/rate/hostile-XML cases are explicitly synthetic;
no live request runs in tests. A first legacy-ID probe returned HTTP 500; the
successful recorded old-style example is distinct and does not relabel that error
as absence. Captures are historical metadata, not benchmark inputs or quality data.

This draft is stacked on #117's proposed contract. Peer contract/history review
and the base merge/retarget gate remain; no production wiring, shared evaluation
change, held-out source/label access, inference or quality claim is included.

Sources checked 2026-11-15:
[API manual and version semantics](https://info.arxiv.org/help/api/user-manual.html),
[API rate limits](https://info.arxiv.org/help/api/tou.html).
