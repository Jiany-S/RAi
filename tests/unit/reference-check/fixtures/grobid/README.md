# Saved upstream TEI excerpt, not a local endpoint capture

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
