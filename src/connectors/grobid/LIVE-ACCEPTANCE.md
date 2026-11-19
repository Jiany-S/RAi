# GROBID 0.9.1 live development acceptance

Recorded on 2026-11-19 using the actual local CPU service and three compiled,
versioned arXiv PDFs from the frozen CC-BY-4.0 development split. All three HTTP
extractions and restricted TEI-to-RC07 projections succeeded. Replaying each
captured response offline gave the same count. No production code change was
needed; the earlier environment blocker was resolved by starting Docker Desktop.

## Runtime and request provenance

- Image tag requested: `grobid/grobid:0.9.1-crf`.
- Resolved image digest: `grobid/grobid@sha256:223957791ac2bbe48609dcc58a689b16b60baeae13a8734ef440ae6bfb38f4cd`.
- Local image ID: `sha256:582dcab95710c29c0d2fd18af3f420f848649fb7566341d2eec1a32d4306da97`.
- `/api/version`: `{"version":"0.9.1","revision":"0.9.1"}`;
  `/api/isalive`: `true`.
- Endpoint: `http://127.0.0.1:8070/api/processReferences`; the only published
  container port was bound to host loopback. The owned test container was stopped
  after capture.
- Multipart `application/pdf` input named `document.pdf`,
  `includeRawCitations=1`, `consolidateCitations=0`, `consolidateHeader=0`,
  `Accept: application/xml`. No external consolidation, API credentials, model
  API, TeX execution or source modifications.
- One PDF at a time, no retries; configured request/body deadline 120 seconds
  (supported override; the connector's default remains 60 seconds). Existing
  bounds remain 20 MiB PDF and 4 MiB XML.

## Observed extraction counts

| Frozen development PDF                             | PDF bytes | Extracted references | Offline replay | Observed request ms |
| -------------------------------------------------- | --------: | -------------------: | -------------: | ------------------: |
| [2608.12689v1](https://arxiv.org/pdf/2608.12689v1) |   1518351 |                   59 |             59 |               14632 |
| [2608.15054v1](https://arxiv.org/pdf/2608.15054v1) |  13801346 |                   56 |             56 |                2803 |
| [2608.18656v1](https://arxiv.org/pdf/2608.18656v1) |    714302 |                   46 |             46 |                1658 |

These are counts of emitted records, **not** accuracy, recall, completeness,
citation truth or a quality evaluation. Each report is `patchable: false`;
all field spans refer to generated BibTeX, never to PDF/source locations. No gold,
validation or held-out inputs were opened, and no benchmark labels were changed.
The PDFs were compiled by arXiv, not by executing their untrusted TeX locally.
They are the original published PDFs of the selected development papers;
injected/blinded v0/v2 PDF compilation was not part of this check.

The initial download of `2608.10602v1` was rejected by the existing 20 MiB PDF
capture limit. The next three fixed development papers above were used for this
engineering acceptance check. The corpus and split assignments were unchanged;
this is not a resampled benchmark or a representative quality sample.

## Captured byte identities

| PDF          | PDF SHA-256                                                        | Full TEI response SHA-256                                          |
| ------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 2608.12689v1 | `295732cb0a5e6fa7ec98a232c19ed66cedbef1a17b52c3d060304c82916a846d` | `f3b21a9bfb62ca301d0edd3bb60a17a0bd7514ab856d7f48fd053417ce61e1eb` |
| 2608.15054v1 | `3b19257c49f0e667527371b0201d33b840af1e42cd4e0163f81fdd76339edaf0` | `4aa487fc43624c18358f9ae1e95490d0e5e87c736f03586b4e69fd7217813998` |
| 2608.18656v1 | `9e8cd6edef18b44f6aed4a09f589c5293fef1c148c0accda9a1ff801992cc708` | `950a67b99772c75c53c8669470f9ab796b4c1ed6adb7c4cc7117da78b6c7f07f` |

These hashes identify captured bytes; they are not publisher signatures. PDFs,
all three raw responses and runtime/capture logs remain under ignored `.tools/`.
Only the first response (74,985 bytes, 59 references) is committed as an unmodified
offline fixture in `tests/unit/reference-check/fixtures/grobid/`. Its README
records the source paper and CC BY 4.0 attribution. The old upstream 0.4.1 excerpt
remains separately labeled and is not presented as a local 0.9.1 capture.

## Rerun

Start the exact captured image rather than relying on a mutable tag:

```sh
docker run --rm --init --ulimit core=0 --name rai-grobid -p 127.0.0.1:8070:8070 grobid/grobid@sha256:223957791ac2bbe48609dcc58a689b16b60baeae13a8734ef440ae6bfb38f4cd
curl --fail http://127.0.0.1:8070/api/isalive
curl --fail http://127.0.0.1:8070/api/version
```

Select the three exact development PDF versions above, verify their hashes, and
pass their bytes to `createGrobidClient({timeoutMs:120000}).processReferences`
sequentially. Preserve responses before asserting counts; changed output is a new
capture, not permission to rewrite this evidence or claim improved quality.
The committed regression replays the captured response without Docker or network:

```sh
pnpm exec vitest run --project unit tests/unit/reference-check/grobid.test.ts
```

## Remaining gates

The three-PDF live engineering criterion is now met. Shared RC09/RC07 contract and
owner reviews, dependency merges and PR retarget/revalidation remain open. Keep
the issue and PR open/draft until those reviews complete. No paper-wide resolver,
source patching, REST/MCP wiring, expert-label check or automatic merge is claimed.
