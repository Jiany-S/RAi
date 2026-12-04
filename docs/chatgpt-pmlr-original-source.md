# Original PMLR evidence without an invented DOI

An existing bibliography can cite a PMLR paper through its publication URL without
a DOI or arXiv ID. The native source tool's existing `searchTerms` input now
accepts an exact canonical publication URL such as
`https://proceedings.mlr.press/v70/guo17a.html`. Returned bibliography URL hints
guide ChatGPT to that action. This path retrieves the original publisher PDF;
it does not substitute an arXiv revision for a PMLR publication.

The provider accepts only the original spelling
`https://proceedings.mlr.press/v<VOLUME>/<PAPER>.html`. Queries, fragments,
credentials, ports, encoded aliases, traversal and other hosts are refused.
The metadata must name that exact page, PMLR and its corresponding same-path PDF.
A publisher-advertised HTTP PDF link is upgraded only to the exact same HTTPS
publisher path. The separate downloader uses the existing all-public-DNS check,
pinned TLS address, no redirects and no cookies or forwarded credentials. It does
not change the native-upload host configuration or permit general URL fetching.

One selection has a shared 30-second cancellation budget, 128 KiB of metadata,
5 MiB of original PDF, at most 20 physical pages and 80,000 extracted characters.
Page/character/empty-page limits stay explicit. Its two downloads share that
search's unchanged configured public-evidence request ceiling. Each search owns
its counter, including index retry dispatches; sequential/concurrent researchers
cannot exhaust a process-wide lifetime counter. Shared index resolver instances
retain their existing pacing and queues. The review's existing persisted
80-source-read guard is retained; failed operations that throw before saving do
not commit a source-read increment. Metadata is parsed as inert citation fields; no HTML,
JavaScript, TeX or model runs. No OCR is introduced.

Each retained source page records the canonical publication/PDF URLs, raw PDF
hash/size, metadata hash, retrieval time, extractor/configuration identity,
physical-page number, page-text hash and extraction coverage. Provenance is
`retrieved`. PDF text limitations and exact page receipts remain visible in
evidence. A source read returns up to three passages plus bounded page IDs for
additional reads. Up to 20 publication pages fit the existing 40-source review
bound. An explicit publication URL bypasses unrelated cached search suggestions.

## Existing bibliography reuse

The backend can bind a retrieved page to exactly one entry in the current
reachable bibliography. Its literal canonical URL, normalized full title,
complete ordered authors and exact year must agree. Comma-ordered author names
are supported; initials are not silently expanded. DOI/arXiv-bearing entries do
not use this no-ID branch. Duplicate keys/URLs, dynamic URL macros or metadata
disagreements withhold the binding.

The trusted binding retains current draft revision, Bib file/key, exact original
entry hash, publication URL and raw PDF hash. It is saved with the source and
revalidated by the formatter before an editable preview. This creates only a
citation to that existing key. The original Bib entry stays byte-for-byte intact;
no identifier, new bibliography entry, metadata repair or cross-version alias is
invented. Unbound source insertion retains the DOI/arXiv requirement.

The model cannot supply this binding through assessment inputs. Exact inspected
quotes, semantic support, attribution, supported-preview eligibility, source
generation and the authenticated app's separate acceptance remain required.
Source retrieval or a supported proposal changes no original manuscript bytes.
Exports contain accepted edits only and retain the existing stale-source checks.
The added receipt fields are optional in existing JSON checkpoints. No migration,
grant, UI, MCP registration/input, upload or GitHub changes are involved. Source
results include the documented URL hints and additional page IDs.

## Failure and evidence boundaries

| Case                                                               | Result                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Noncanonical/out-of-scope URL, redirect or private DNS answer      | No permitted source retrieval.                                      |
| Metadata page/PDF link disagrees with the selected canonical paper | No PDF follow-up or editable preview.                               |
| Size/deadline/cancellation/extraction failure                      | Static failure; no fabricated empty-paper or support verdict.       |
| Bib URL/title/authors/year/key/entry hash or PDF binding mismatch  | No existing-key preview.                                            |
| Insufficient/ambiguous evidence or unaccepted proposal             | Acceptance/export remains unavailable for that proposal.            |
| Restart                                                            | Optional saved publication receipts and accepted decisions persist. |
| Changed owned source generation                                    | Prior review and export are stale.                                  |

Focused synthetic tests cover these boundaries and exact unchanged Bib/assets in
accepted-only ZIP export. Actual anonymous retrieval of Guo et al.'s PMLR PDF is
recorded separately under ignored `.tools/source-usability-calibration/`; it is
retrieval/extraction evidence, not model assessment, native app acceptance,
scientific correctness or a comparative improvement claim.

Ordinary **uploaded** no-ID supporting PDFs remain governed by the existing
upload identity guard and are outside this change. General search ranking,
generic cached-query recovery, arXiv adapter/state issues and JATS text projection
remain separate diagnosed followups. The selected PMLR path avoids those indexes.
