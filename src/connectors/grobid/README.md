# Local GROBID reference extraction (RC23 draft)

`createGrobidClient().processReferences(pdfBytes, {signal})` sends a supplied PDF
to the fixed `http://127.0.0.1:8070/api/processReferences` endpoint. There is no URL
option. The connector does not fetch PDFs, read files, invoke a model API, or
write changes. The caller must select an authorized development PDF.

Start the pinned CPU container after confirming Docker is available and the image
is approved locally:

```sh
docker run --rm --init --ulimit core=0 --name rai-grobid -p 127.0.0.1:8070:8070 grobid/grobid:0.9.1-crf
curl http://127.0.0.1:8070/api/isalive
curl http://127.0.0.1:8070/api/version
```

`docker run` may download an absent image; that setup step is operator controlled.
This implementation does not pull images or start services. Do not substitute a
public demo endpoint or expose port 8070 to the network. The image is pinned to a
version tag, not an immutable image digest. Record the actual image digest and
`/api/version` alongside live acceptance results.

Requests use `application/pdf` multipart input, an anonymous `document.pdf`
filename, `Accept: application/xml`, `includeRawCitations=1`, and both consolidation
parameters explicitly set to `0`. Consolidation must remain disabled so the
service does not query external metadata providers. Redirects fail. There are no
retries or provider credentials. A trusted local service must actually occupy the
fixed port; the client does not attest its binary or reported version.

There is one active extraction per client instance and no waiting queue. A
concurrent call returns `busy`. Coordinate multiple client instances/processes at
the caller. Input is capped at 20 MiB and must start with `%PDF-`; this signature
check does not establish that a PDF is valid or safe. XML responses are capped at
4 MiB, decoded as strict UTF-8, and must have XML content type and HTTP 200. Other
status codes, including 204 and 404, are visible failures rather than a claim of
zero references. HTTP 503 returns `busy`. A successful explicit empty TEI
`listBibl` returns count zero.

The request and streamed body share a 60-second deadline, configurable from 1 to
120000 ms. Caller cancellation bounds both phases, including uncooperative test
ports. Abort cancels local I/O; a timed-out server may still be processing its PDF.
Callers should wait for service recovery before submitting more work. Failure
results contain static reasons, with an HTTP status where relevant, and never raw
server errors. Transport injection is an offline test seam.

The restricted TEI reader rejects DTDs, custom entities, processing instructions,
malformed nesting, foreign bibliographic record namespaces and unknown record
kinds. It never evaluates XML or follows schema locations. Limits are 32 element
levels, 20000 nodes, 32 attributes per tag, 16 KiB per tag, 16384 normalized
characters per mapped value, and 1000 references. Incompatible repeated scalar
titles, years, DOI or arXiv values fail visibly instead of silently choosing one.
A record with no mapped metadata and no raw reference is invalid. This is a
purpose-specific reader, not an XML or TEI validator.

`parseReferencesTei(text)` also exposes the offline projection. The returned
`pdf-reference-report` is explicitly `patchable: false`. Its `document.entries`
are the proposed RC07 `Entry` objects, obtained by encoding literal TEI text into
generated BibTeX and passing it through the RC07 parser. Fields use its raw
expression representation. All spans point into **that generated report source**;
they are neither PDF offsets nor source `.bib` locations. Report-local keys
`pdf_ref_1`, etc. never identify a user's existing bibliography entries. Preserve
this provenance through downstream reporting and refuse source patch operations.

Mapping covers work title, ordered author names, journal/book title, published
year, publisher, volume, issue, pages, DOI and arXiv ID. Unknown fields stay absent;
raw citation and original TEI ID are retained separately. Entity text and mixed
inline text are decoded, whitespace normalized, and TeX control characters escaped
before RC07 parsing. Article/book/inproceedings classifications are simple TEI
structure heuristics, not verified publication classifications. No resolver
matching, citation-veracity verdict, PDF coordinates, or source-edit integration
is included. The shared RC09 contract review still gates integration even though
local TEI extraction does not need a network resolver call.

Offline tests use an unmodified local 0.9.1 response, an explicitly labeled saved
upstream excerpt, and synthetic fault cases. They make no HTTP or model calls.
The historical upstream excerpt identifies producer 0.4.1 and remains distinct
from the new local capture.

On 2026-11-19, the pinned local 0.9.1 service processed three frozen CC-BY
development PDFs successfully: 59, 56 and 46 references. No production change was
needed. See [live acceptance](LIVE-ACCEPTANCE.md) for exact versions, hashes,
container digest, limits, request settings and remaining review gates. The PDFs
were already compiled by arXiv; no TeX was executed. These counts show successful
extraction/projection, not accuracy, completeness, citation truth or model quality.
Keep issue 98 open and this stack draft until shared contract/API and owner review
pass. Base: proposed RC07 parser PR118, including `d2763a0`.

Primary protocol/container documentation:
[GROBID REST services](https://github.com/grobidOrg/grobid/blob/0.9.1/doc/Grobid-service.md),
[GROBID Docker setup](https://github.com/grobidOrg/grobid/blob/0.9.1/doc/Grobid-docker.md).
