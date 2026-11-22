# DBLP SPARQL resolver (RC-22 / #97)

`createDblpResolver({ fetch?, now?, sleep? })` implements RC-09. It uses only
`https://sparql.dblp.org/sparql`, POSTed form-encoded SELECT queries, and SPARQL
JSON responses. No search-API challenge bypass, credentials, paper uploads, new
dependencies, model calls or identity/fabrication decisions.

## Retrieval and metadata

`lookupById({ doi }, { signal? })` accepts bare DOI, `doi:` and doi.org URL forms.
It looks up the supplied DOI and its lower/upper-case variants as indexed IRIs.
ArXiv-only IDs are explicitly unsupported, not missing-paper or outage evidence.

`lookupByEntry({ title, authors?, year?, venue? }, { signal? })` performs indexed,
case-sensitive **literal title** lookup, tolerating a terminal period. It is not
fuzzy search; different casing, TeX markup, typos or other title variants may need
another index. Other reference fields are accepted but do not filter this query.
An empty result means this bounded lookup returned no candidates, not proof that
DBLP does not contain the paper. Metadata matching belongs downstream.

The first SELECT chooses at most five publication IDs. A second request expands
only validated DBLP IDs using explicit VALUES inside the optional joins. This
avoids the broad optional-join timeout observed in a bounded live probe. Every
selected ID must appear in expansion; omitted/substituted IDs, conflicting
metadata and provider-disclosed truncation fail visibly rather than return a
partial success. An empty selector needs no expansion request.

Records map title, year, BibTeX type, DOI, venue, source URL and retrieval time.
Author signatures preserve numeric source order, raw DBLP names and observed
primary creator names; the primary name is used for display when present. No
homonym suffix is guessed away when only a raw name is available. This does not
infer structured surnames or certify a complete real-world author list.

`dois`, `venues` and `authorSignatures` retain alternatives/raw evidence. A DOI
lookup prefers its observed matching DOI. With multiple alternatives and no
single observed value, the base `doi`/`venue` is null. Unbound metadata remains
null/empty/unknown. `abstract` and `arxivId` are unknown in this query. Metadata
strings are untrusted inert text, not rendered markup.

## Safety and availability

Query grammar is fixed. User terms are escaped SPARQL literals; supplied text
never becomes a SERVICE clause or endpoint. Expanded publication IRIs must be
HTTPS DBLP `/rec/` URLs, with no credentials, query, fragment or traversal.
Redirects are forbidden. Queries are read-only; no input files are written.

One shared instance serializes requests through body consumption, with a chosen
conservative one-second dispatch gap. This is an application throttle, not a
claimed published DBLP allowance. Retry-After cooldown covers subsequent callers
as well as retries. 429/5xx retries are bounded to three attempts, at least five
seconds apart, with excessive waits returned visibly. Network errors are not
automatically retried. Instances/processes need operator-side coordination.

Each HTTP request has a five-minute admission bound, a fresh 30-second active
budget after admission/pacing and ten seconds per attempt. Server query timeout
is requested as five seconds. The queue holds at most 256 requests; further calls
return busy. A logical positive lookup uses two such requests; callers can supply
one AbortSignal to bound the whole operation. Cancellation also bounds injected
noncooperating transports/readers.

Responses are capped at 2 MiB with strict UTF-8; encoded requests at 128 KiB.
At most five candidates, 1,000 author positions per record, 1,024-character source
IRIs and 5,000 expansion rows are accepted. LIMIT 5001 detects the row boundary;
larger/disclosed truncated results are unavailable. HTTP errors, JSON/protocol
errors and missing expansion are not absence. Returned reasons omit raw provider
bodies/query errors, which may contain user search text.

## Validation and integration gate

Tests replay exact public title/DOI/empty selectors and both corresponding
metadata expansions. Fault, cancellation, rate, injection and malformed-result
cases are explicitly synthetic. Provenance/hashes are in the fixture README;
tests make no network call. These historical metadata captures do not establish
retrieval recall, benchmark/model quality or workshop coverage.

This draft is stacked on #117's proposed interface. RC-16's resolve implementation
is not yet available in this checkout; its owner should register
`createDblpResolver()` in the resolver collection after contract review. That
binding and the base merge/retarget remain required before #97 closes. No shared
workflow/evaluation/migration or production composition is changed here.

Primary sources checked 2026-11-15:
[DBLP endpoint](https://sparql.dblp.org/),
[current RDF schema](https://dblp.org/rdf/docu/),
[DBLP signatures tutorial](https://github.com/dblp/kg/wiki/dblp-KG-Tutorial),
[SPARQL JSON format](https://www.w3.org/TR/sparql11-results-json/).

DOI identity uses ASCII-only case folding; non-ASCII letters remain distinct.
If the fast exact-IRI variants are empty, a second bounded selector matches
ASCII letters using explicit character classes, preserving non-ASCII case.
This may require a broader index scan; the existing timeout/rate/row limits
still apply. A failed fallback remains unreachable, never a definitive miss.
Only two successfully empty selectors produce a DOI not-found result. This
fallback is covered by synthetic selector tests, not a new live capture.
