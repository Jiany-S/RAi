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
researcher supplies ordinary files. Original relative paths, filename spelling,
UTF-8 BOMs, line endings, comments, bibliography data and binary assets are retained.
Entry ordering and ZIP timestamps are deterministic; source bytes are never
repaired, renamed or normalized. A single recognized `.pdf` or `.zip` passes
through byte-for-byte. Multiple project ZIPs or PDF-only selections require a
clear manuscript selection; PDF graphics alongside TeX remain ordinary assets.

The port returns the bytes only to its trusted caller, plus a preparation receipt:
`filename`, `mediaType`, `inputKind`, `state`, bounded `issues`, `limitations`,
`fileCount` and original filename/SHA-256/size receipts. Static
`ManuscriptFilesError.code` values cross failure boundaries. Temporary native
file URLs are never accepted or retained here. Native selections do not receive
GitHub repository or commit provenance.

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

The focused unit suite is `tests/unit/chatgpt-manuscript-files.test.ts`. It checks
ordinary standalone and multi-file source preparation, exact binary preservation,
deterministic envelopes, unchanged PDF/ZIP input, missing-dependency retention
through owned extraction and a reopened review/export, safe incomplete recovery,
encoding, alias/traversal/private-path refusal, size limits, corrupt archives and
cancellation. These are engineering checks using synthetic inputs. They do not
establish actual native file-transfer success, successful LaTeX compilation,
semantic citation accuracy, scientific acceptance or improvement over vanilla GPT.
