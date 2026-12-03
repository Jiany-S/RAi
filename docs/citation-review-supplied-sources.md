# Owned supplied-source development profile

With `RAI_REVIEW_SUPPLIED_SOURCES=true`, the owned host exposes the twenty-tool
`owned-source-review@4` development catalog. It retains `researcher-section@1` and adds
`cited_context`, `source_text`, `inspect_cited`, `record_cited_assessment`, and `cited_report`
under `rai_project_review_`. The default fifteen-tool catalog remains available with the flag
off. The eight-tool evaluator and local thirteen-tool profile have their own contracts.

Include a UTF-8 `rai-sources.txt` in the researcher-selected source ZIP. Its contents use the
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

ChatGPT may search or read exact source windows and use their returned selection receipts for
existing citations. Missing-citation inspection searches the same immutable corpus. Both paths
use the existing evidence code and source/version provenance. The selected TeX range limits
existing citation occurrences as well as paragraph review. Nearby text supplies context.
Models cannot register arbitrary URLs, fetch private full text or create researcher decisions.

The signed-in page shows existing-citation proposals and their inspected text alongside the
missing-citation workflow. Save retains these proposals and coverage in the existing journal.
Accepted source downloads still use the separate browser decision channel. Current v2 saved
reports can also recreate their accepted source copies after restart by validating each stored
preview against the original current owned source. An active model session is unnecessary for
that deterministic export.

## Engineering evidence

`tests/e2e/owned-source-bundle.test.ts` exercises the actual MCP SDK with an injected owned
snapshot repository. It covers the 20-tool opt-in, exact versioned text, section-limited cited
coverage, gap evidence from the same corpus, durable cited guidance, foreign owner refusal,
source-only replacement and restoration with the same draft revision, forged bundle fields,
large author metadata, and a source change during final authentication. Default MCP tests retain
the fifteen-tool contract. PostgreSQL/HTTP journey tests cover restarted saved export, exact ZIP
bytes, stale and forged decisions, browser-session revocation and CSRF.

These checks use synthetic identity, source text and judgments. The small public paper comparison
has a separate frozen operator setup and first-response record. Its model judgments and native
client status require their own evidence.
