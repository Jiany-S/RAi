# Owned supplied-source development profile

With `RAI_REVIEW_SUPPLIED_SOURCES=true`, the owned host exposes the twenty-tool
`owned-source-review@4` catalog with `supplied-source-development@2`. It retains
`researcher-section@1` and adds
`cited_context`, `source_text`, `inspect_cited`, `record_cited_assessment`, and `cited_report`
under `rai_project_review_`. The default fifteen-tool catalog remains available with the flag
off. The eight-tool evaluator and local thirteen-tool profile have their own contracts.

For normal researcher use, [add ordinary supporting PDFs in the portal](citation-review-supporting-pdfs.md).
The server stores owned original PDFs and deterministic page receipts and builds the source snapshot.
As an optional technical fallback, include a UTF-8 `rai-sources.txt` in the selected source ZIP. Its contents use the
existing strict `rai-source-snapshot@1` JSON schema, with records and permitted document text
units. Each document names an exact DOI or versioned arXiv work, source ID, access basis, text,
and optional page or section. The existing snapshot and corpus validators enforce metadata,
text, work/version and aggregate bounds. Unknown fields, including purported approval or
verification fields, are refused. This file is separate from TeX/BibTeX and never becomes an
editable manuscript paragraph.

The signed-in upload determines ownership and the permitted source scope. These supplied
observations can support a metadata match within that snapshot. They do not establish a fresh
publisher identity check. The hosted report and evidence disclose the replay mode, contributor
count and omitted oversized metadata. Exact inspected source text remains available. Importing
source text neither approves changes nor expands an external source grant. Replacing or deleting
the uploaded snapshot withdraws access to its source bundle.

ChatGPT may search or read exact source windows with `rai_project_review_source_text`. Pass the
returned full-text `selectionId` to existing-citation inspection or send `input: { selectionId }`
to `rai_project_review_inspect_evidence` for a proposed gap. The same current receipt can be used
for multiple claims, each with a separate evidence assessment. For a new gap search use
`input: { searchTerms }`. The supplied-source catalog refuses mixed input and additional fields
such as DOI, work and replacement text. When open reports `suppliedSourceBundle` as false, the
configured and authorized public adapter still accepts `{searchTerms, discoveryOnly: true}` and
then `{candidateId}`. Public discovery does not run for a project with an uploaded bundle.

Receipt reuse binds the exact supplied bytes, source hash and offsets within the current owned
review and performs no additional corpus search or network fetch. A missing exact identity or
arXiv version leaves no reusable candidate. An old or foreign receipt cannot supply text. The
model still judges whether the exact claim is supported. The selected TeX range limits existing
citation occurrences as well as paragraph review, and nearby text supplies context. Models
cannot register arbitrary URLs, fetch private full text or create researcher decisions.

The signed-in page shows existing-citation proposals and their inspected text alongside the
missing-citation workflow. Save retains these proposals and coverage in the existing journal.
Accepted source downloads still use the separate browser decision channel. Current v2 saved
reports can also recreate their accepted source copies after restart by validating each stored
preview against the original current owned source. An active model session is unnecessary for
that deterministic export.

## Engineering evidence

`tests/e2e/owned-source-bundle.test.ts` exercises the actual MCP SDK with an injected owned
snapshot repository. It covers the 20-tool opt-in, exact versioned text, section-limited cited
coverage, reuse of one exact source receipt for two independently assessed gap previews,
wrong-version and foreign receipt refusal, durable cited guidance,
source-only replacement and restoration with the same draft revision, forged bundle fields,
large author metadata, and a source change during final authentication. Default MCP tests retain
the fifteen-tool contract. The source-window unit test checks that receipt reuse does not search
the corpus again and leaves the local corpus tool input alone. PostgreSQL/HTTP journey tests cover restarted saved export, exact ZIP
bytes, stale and forged decisions, browser-session revocation and CSRF.

Catalog hashes below are SHA-256 of the UTF-8 MCP SDK lists sorted by tool name, with
two-space JSON indentation and a trailing newline. The default catalog and server instructions
matched the preceding development revision byte for byte.

| Catalog              | SHA-256                                                          |
| -------------------- | ---------------------------------------------------------------- |
| Opt-in 20-tool list  | f8cd976529b4f38c71c29928e4a298ad026a022b71ae8172076d09f2bd632444 |
| Default 15-tool list | 8c4398c7a9608661e55eff02c435306eeca8aa701dfc2d8bd210176b6b37cba2 |

These checks use synthetic identity, source text and judgments. The
[source development results](citation-review-source-development-results.md) report the
separate frozen comparison, exposed F01 repair and first native attempt. The experiments used
developer-prepared source bundles, and the pilot still requires authorized researcher enrollment.

On exact transport candidate `1dd3876`, one actual native refresh exposed all 20 tools. A native
selected-section review then produced a supported preview and usable active/saved source ZIPs
after scripted browser decisions. This establishes the bounded engineering journey with the
supplied bundle, not private publisher access, real researcher acceptance or a quality/token win.
