# Native tool contracts

The live schemas and returned references are authoritative. This document describes the
ChatGPT-native contract, not the historical local eight-tool or owned-review profiles. Copy
server-issued references internally; a normal researcher should not calculate IDs or offsets.

| Tool                             | Purpose                                                                                         |
| -------------------------------- | ----------------------------------------------------------------------------------------------- |
| `rai_review_import_file`         | Import one host-selected PDF or LaTeX ZIP with a real temporary file reference.                 |
| `rai_review_import_files`        | Import one PDF/ZIP, standalone TeX, or selected original source dependencies.                   |
| `rai_project_import_status`      | Follow the returned owned import until extraction is ready/partial or needs recovery.           |
| `rai_review_import_repository`   | Import a supported public GitHub manuscript at a resolved commit.                               |
| `rai_review_import_github_files` | Import exact selected files from the user's separately permitted GitHub connection.             |
| `rai_review_import_source`       | Attach a supporting paper using the actual supplied-identity or bibliography binding schema.    |
| `rai_review_open`                | Open the returned owned project/snapshot and obtain its durable native review reference.        |
| `rai_review_work`                | Read the next bounded exact manuscript batch, source hints, instructions and budgets.           |
| `rai_review_record`              | Record an assessment, including empty findings, for every issued unit in that batch.            |
| `rai_review_source`              | Inspect a permitted source/page/window or run one bounded evidence query.                       |
| `rai_review_propose`             | Save the question, inspected receipt/quote/support proposals, optional wording and stop reason. |
| `rai_review_panel`               | Render the intake surface or an existing saved review and its current researcher decisions.     |

Use the returned handle, current expected version, batch ID and unit IDs. A record contains one
assessment per issued unit, with each exact claim, finding kind, reason and ambiguity. A missing
unit is not assessed. An empty findings list is valid inside a unit's assessment, not in place of
the required per-unit entries. The current nextAction describes available work after recording;
normal host authorization and the user's requested scope still apply. Do not fabricate version increments.
Every current review summary includes `traversal`: prepared, assessed, remaining prepared and
unavailable unit counts, plus `nextAction` and a same-handle resume call. Work with a nonempty
batch points to record; a saved record, source/proposal response or render with remaining prepared
text points back to work. A per-question evidence stop or durable save is not a manuscript
completion condition. The exact server `prepared-scope-assessed`/`remainingPrepared:0` checkpoint
ends the prepared sweep; `batch:null` corroborates it. A completed operation may request one
panel render; completed renders and panel reads return `nextAction:null` with finish guidance.
Rendering partial work still points back to work. Unknown prepared counts remain recovery, not
completion. Actual host/tool
limits or an explicit user stop require an honest partial checkpoint and same-review continuation.

Recording assessments and proposals writes saved review state. It does not accept or reject a
proposed manuscript change. Tool metadata, traversal fields and their instructions do not grant
permission, override host approval prompts or authorize the app-only researcher decisions.

A source query returns inspected passages and receipt IDs, access scope and limitations.
Prefer an exact DOI or arXiv identifier supplied by the researcher/bibliography over title
discovery: pass `doi:10.1234/example` or `arXiv:1706.03762v7` alone in `searchTerms`.
Bare identifiers and exact doi.org/arxiv.org identifier URLs are also parsed; the server calls
its existing fixed index endpoints, never the supplied URL. A requested arXiv version must
match the observed index response. These index routes return abstracts only, not original
paper PDF pages; preserve that limitation. Missing abstracts, unsupported DOI registration
agencies and unavailable indexes remain unresolved; do not substitute a different paper or version.
Proposals quote exact text from those receipts and use the schema's support values:
`supported`, `contradicted`, or `insufficient`. Judge the complete replacement, when supplied.
No inspected text means no affirmative semantic support. For source projects the server formats
compatible citation insertions and bibliography edits; the model cannot force an arbitrary patch.

The panel alone uses `rai_review_panel_read`, `rai_review_decide`, and `rai_review_download`.
Those app-only calls require authenticated ownership and private version-bound UI authority;
their capabilities and temporary download tickets are not model context. Do not call them as a
model or copy their payloads into conversation. Researcher preference is not an approval receipt.

File parameters are host materialized objects, not developer URLs or local filesystem paths.
Preserve original filenames and relative paths. Respect byte, metadata, member and time budgets;
missing dependencies receive explicit original-file recovery. Supporting papers do not belong
in the manuscript source-set input.

Reopen a saved review with its existing reference. Expired UI authority can be renewed through
the normal authenticated render path; it does not authorize a stale-source decision. On a source
change obtain a fresh current review rather than replaying old receipts or accepted edits.
