# GROBID TEI fixtures

## Captured local 0.9.1 response

`local-0.9.1-2608.12689v1.tei.xml` is the unmodified 74,985-byte response from
`http://127.0.0.1:8070/api/processReferences`, captured on 2026-11-19. The service's
`/api/version` returned `{"version":"0.9.1","revision":"0.9.1"}`. Its exact image
digest, request settings, PDF hash, other two development results and reproduction
commands are in [the live acceptance record](../../../../../src/connectors/grobid/LIVE-ACCEPTANCE.md).

Input: the compiled PDF of [arXiv:2608.12689v1](https://arxiv.org/abs/2608.12689v1),
one of the frozen development papers, recorded as CC-BY-4.0 by `corpus.json`.
Attribution belongs to the authors of that linked paper and the cited works;
the source [CC BY 4.0 license](https://creativecommons.org/licenses/by/4.0/)
is separate from GROBID's software license. This artifact contains extracted
bibliographic metadata and raw reference strings only; no PDF or manuscript body
is committed. Extraction artifacts are retained without correction or expert labels.

SHA-256: `f3b21a9bfb62ca301d0edd3bb60a17a0bd7514ab856d7f48fd053417ce61e1eb`.
It maps to 59 report-only entries with generated BibTeX spans. Offline replay
checks the exact bytes, count, raw references and span provenance; it neither
starts Docker nor calls the service. Folder attributes preserve captured line
endings and trailing whitespace. The original PDFs and all full capture/run
metadata remain ignored under `.tools/`.

## Saved upstream TEI excerpt, not a local endpoint capture

`upstream-bibliography-excerpt.tei.xml` contains the first two bibliography
`biblStruct` elements, verbatim, from the saved GROBID upstream fixture:

https://github.com/grobidOrg/grobid/blob/523bb8e97f357e93682dc4eaa6d22faa8b5b93de/grobid-core/src/test/resources/xslt/sample2.tei.fulltext.xml

Fetched as raw bytes from the `0.9.1` tag on 2026-11-16. Upstream tree/commit
`523bb8e97f357e93682dc4eaa6d22faa8b5b93de` was resolved before extraction. The
upstream file's SHA-256 is
`470ca16781932f13cc8a2264d6f526f81853e8b43d09fb5619736193660ecd26`.
The excerpt's SHA-256 is
`a6413cf78b744449f26422adef098244dc3e6f9e2dab8da80dfbf4f80ad216a5`.
The test checks this hash to keep the saved evidence distinct from synthetic data.

The enclosing minimal TEI/text/back/div/listBibl wrapper was created for this test;
it is a documented modification. The first upstream `biblStruct` belongs to the
paper header and was skipped. Only the next two bibliography elements are
retained. No body text or paper PDF is included. Preserve existing extraction
artifacts such as `ar- ticle`; this is not corrected or labeled ground truth.

The upstream header identifies GROBID **0.4.1** and timestamp
`2016-08-11T21:15+0000`. This is saved upstream output included in the 0.9.1
repository, not a 0.9.1 `processReferences` response produced during this work.
It exercises compatibility with actual TEI-shaped metadata, not current-model
quality, local availability, benchmark extraction counts, or a full live response.
All fault/Unicode/limit/transport test inputs are explicitly synthetic and are
never described as recorded GROBID responses.

Attribution: upstream GROBID project and contributors. Upstream source is
[Apache-2.0](https://github.com/grobidOrg/grobid/blob/523bb8e97f357e93682dc4eaa6d22faa8b5b93de/LICENSE).
The retained bibliography is factual metadata; no paper-content license is
inferred from the repository license.
