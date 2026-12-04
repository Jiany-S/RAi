# Ordinary manuscript files in ChatGPT

`prepareManuscriptFiles` in `src/chatgpt-review/manuscript-files.ts` accepts an
already authorized selection of `{ filename, bytes }` files. The transport fetches
the selected native files and enforces its host, authorization, 24 KiB manifest
and shared deadline rules. This domain port has no URL, provider credential,
network, filesystem, model or TeX-execution capability.

The transport's exact-host list remains the default. The trusted, default-false
`RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS` option admits only the anchored observed
`oaisdmntpr[a-z0-9]{1,14}.blob.core.windows.net` native family. It is bounded
egress admission, not proof that OpenAI operates a matching account or that a file
is authentic. All URL/DNS/TLS, byte/deadline, cancellation and final authorization
controls still apply. GitHub and evidence download policies are independent. See
[intake configuration and limitations](citation-project-intake.md).

A standalone `.tex` file or selected TeX/BibTeX, styles and assets receives an
internal deterministic ZIP envelope for the existing owned import service. The
researcher supplies ordinary files. Original upload names and hashes remain in the
receipt. UTF-8 BOMs, line endings, comments, bibliography data and binary assets
stay exact. Selected source paths may be linked by the literal-dependency rule
below; no file content is rewritten. Entry ordering and ZIP timestamps are
deterministic. A single recognized `.pdf` or `.zip` passes
through byte-for-byte. Multiple project ZIPs or PDF-only selections require a
clear manuscript selection; PDF graphics alongside TeX remain ordinary assets.

The port returns the bytes only to its trusted caller, plus a preparation receipt:
`filename`, `mediaType`, `inputKind`, `state`, bounded `issues`, `limitations`,
`fileCount`, original `sourceHashes` and deterministic `sourceBindings` receipts. Static
`ManuscriptFilesError.code` values cross failure boundaries. Temporary native
file URLs are never accepted or retained here. Native selections do not receive
GitHub repository or commit provenance.

## Restoring selected source layout

Native file libraries may expose `references(1).bib` while the manuscript still
declares `\bibliography{references}`. Selected plain-source preparation can place
those exact uploaded bytes at the literal `references.bib` path. A flattened
`method.tex` can likewise link to one declared `sections/method.tex`. Original
ZIP/PDF and GitHub intake bypass this rule.

A binding requires one safe literal root/file-relative target, one matching
selected basename, and no competing target or case/Unicode/file-directory alias.
One final numeric duplicate form (`references(1).bib` or `references (12).bib`)
may match after removing only that suffix. Matching is case-sensitive. The pattern
does not prove that ChatGPT renamed the file or authenticate its identity.
An upload with an explicit directory stays in that directory: `assets/references.bib`
cannot move to `refs/references.bib`. A numeric duplicate suffix can normalize within
the same supplied directory; only an unqualified basename can gain a literal directory.
The document root and already canonical files never move to another target.
Every selected TeX fragment, including unlinked ones, is inspected with the existing
masked parser so traversal order cannot consume a competing candidate. Comments,
definitions, verbatim, dynamic arguments, traversal and unsupported paths grant no
binding authority. An uninspectable selected TeX file disables recovery.

The native authority view also withholds every literal `if`/`else` branch, including
nested/custom `if` controls, and declarations in math. Conditions are not evaluated.
Unbalanced conditional/math regions withhold their remaining tail; `\newif\ifdraft`
alone does not open a scope. A child included solely through a guarded edge cannot
authorize or compete for a recovery binding. Comments, definitions and verbatim
retain the base parser's masks. Only native layout authority changes; legacy parsing
and all archived source bytes remain unchanged.
An unmasked literal `\endinput` also withholds later lines of that file from recovery
authority, including a potentially executed conditional stop. Current-line declarations and
parent continuation remain visible; conditions are not evaluated. The mask preserves every
offset and CR/LF/CRLF boundary. Children reached only after the stop cannot authorize or compete
for a binding, while a separate unconditional route remains valid. Definition/comment/verbatim
examples are already masked and do not stop the authority view.

`sourceBindings[{uploadedFilename,manuscriptPath,reason,sha256,byteLength}]` exposes
the original name, linked path, unchanged raw hash and `literal-basename` or
`numeric-duplicate-basename` reason. `sourceHashes` retains the original names.
The MCP result exposes this receipt and instructs ChatGPT to explain it. A permanent
panel/reopen projection is separate work; this slice adds no upload-name database.
No receipt file, manuscript root, bibliography contents, DOI or source identity is
fabricated. The ZIP envelope and later full-project export use linked logical paths
with unchanged bytes, except for separately accepted edits.

Ambiguity, missing files and cycles retain explicit partial/needs-input issues.
The original project ZIP or missing ordinary files are normal recovery; do not ask
the researcher to rename an already linked native file manually. At most32 bindings
and32 visible issues fit the existing32-file/10MiB/30s handoff. Missing bibliography
list members retain separate warnings and truncated issue counts remain explicit.

Preparation states describe parser readiness, not completed review:

| State         | Meaning and recovery                                                                                                                                                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ready`       | A single PDF is ready for owned extraction, or the supplied literal source has one reachable document root with no parser warnings. This does not establish successful compilation, available packages/graphics, evidence support or researcher acceptance.                                            |
| `partial`     | The original source is usable but the parser reported missing includes/bibliographies, ambiguity, skipped cycles or unsupported syntax. Up to 32 issues identify the supplied source locations. Attach missing ordinary files using their existing relative paths or provide the original project ZIP. |
| `needs-input` | Safe source bytes were retained, but root selection, source limits or literal syntax prevent preparation. No root, bibliography, path or document wrapper is invented. The owned importer records its corresponding blocked/failed extraction status.                                                  |

The same `readManualProjectZip` and `prepareSourceFiles` path is used by the owned
processor. Missing-include and missing-bibliography categories are retained in
the snapshot, later panels and exported review report. Root-selection failures
also retain recovery limitations. The existing review panel's imported-files
limitation remains visible after reopening: a selected set does not attest to a
complete repository or dependency inventory. Custom styles, macros, package
availability, graphics and compiled layout are not executed or verified here.

Recovery issues optionally include `reference`, a copied original single-line
include or bibliography command of at most 240 characters. The hint does not
invent a filename, add an extension or guess which bibliography-list member was
missing. File/line/column remain available when the original command is complex
or exceeds that bound.

## Bounds and refusal cases

Selections contain 1–32 regular files with at most 10 MiB of aggregate input and
at most 10 MiB after ZIP-envelope overhead. One 30-second domain deadline bounds
the shared parsing work and observes caller cancellation. An original ZIP retains
the existing archive policy: 500 entries, 16 MiB expansion, 100:1 ratio, checked
CRC/size, supported compression and no symlinks. The 32-file selection limit does
not reduce an ordinary ZIP's internal entry limit. Reachable review text retains
the owned 64-source-file / 1 MB limits.

| Failure                                                                        | Response / trust boundary                                                   |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Absolute, traversal, encoded traversal, backslash, private VCS or `.env` paths | Refuse before wrapping; never normalize an unsafe path into a safe one.     |
| Case/Unicode aliases, duplicate paths or file/directory prefix conflicts       | Refuse instead of overwriting or silently choosing one file.                |
| Invalid UTF-8 TeX/BibTeX, NUL or unresolved Git LFS text pointers              | Refuse with `MANUSCRIPT_SOURCE_ENCODING`.                                   |
| Corrupt/unsafe original archive                                                | Refuse with `MANUSCRIPT_ARCHIVE_INVALID`; nothing is extracted to disk.     |
| Size, count, expansion or owned archive limits                                 | Refuse with `MANUSCRIPT_FILES_TOO_LARGE`.                                   |
| Missing source dependency or ambiguous/missing document root                   | Return explicit partial/recovery state without fabricating files.           |
| Cancellation / deadline                                                        | Stop with `CANCELLED`; no import or source mutation occurs inside the port. |

The focused suites are `chatgpt-manuscript-files`, `chatgpt-source-layout` and the
actual SDK `chatgpt-native-files` test. They check
ordinary standalone and multi-file source preparation, exact binary preservation,
deterministic envelopes, unchanged PDF/ZIP input, missing-dependency retention
through owned extraction and a reopened review/export, safe incomplete recovery,
encoding, alias/traversal/private-path refusal, size limits, corrupt archives and
cancellation. These are engineering checks using synthetic inputs. They do not
establish actual native file-transfer success, successful LaTeX compilation,
semantic citation accuracy, scientific acceptance or improvement over vanilla GPT.
