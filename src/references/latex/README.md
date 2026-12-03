# RC-08 literal LaTeX citation inspection

`locate(sources, { root? })` takes a project-relative POSIX path-to-text map and
returns `{ ok: true, project }` or `{ ok: false, error }`. It performs no filesystem
access, HTTP, TeX execution, macro expansion or model calls. Filesystem/ZIP readers
must supply the map separately. The project snapshots the caller's map.

Root discovery looks for an active literal `\documentclass`; documents using the
`subfiles` class are subordinate when a regular root exists. With multiple roots,
select one explicitly. Unreachable files are not scanned for citations.

Literal `\input`, `\include` and `\subfile` follow `.tex` paths, with or without
the extension; `\input filename` also works. Resolution considers the root's
directory and the including file's directory. If both contain different matching
files, a warning replaces guessing. Parent segments may stay inside the supplied
project; absolute, dynamic and escaping paths are rejected. Each physical file is
scanned once. Cycles, missing includes/bibliographies, ambiguous paths and
unsupported known-command arguments produce located warnings. Consumers must
retain these warnings when reporting partial inspection.

`resolveTexInclude(project, currentFile, target)` shares the parser's literal path resolver for
consumers inspecting include order. It returns only an unambiguous existing `.tex` path, without
reading files or executing TeX. It does not establish that the include is active in the document.

Supported citation commands are `cite`, `citep`, `citet`, `citeauthor`, `citeyear`,
`citealp`, `citealt`, `parencite`, `textcite`, `autocite`, `citeyearpar`, `shortcite`,
`citenum`, `nocite`, `footcite`, `supercite` and `fullcite`, including capitalized
forms, stars and up to two optional notes. Plural `cites`, `parencites`, `textcites`,
`autocites`, `footcites`, `supercites` and `fullcites` support successive key-list
groups, local notes, and up to two global parenthesized notes. Multi-key arguments
produce one occurrence per key. Both short and long heading arguments are scanned.
Unsupported macros containing `cite` with brace arguments produce
`UNLOCATED_CITATION`; blinding must refuse such a source instead of leaking old
keys. Definitions remain inert; an unsupported `mycite` usage is warned.
Natbib configuration commands `citestyle`, `setcitestyle`, `citeindextrue` and
`citeindexfalse` take no citation keys and do not produce this warning.
Bibliography discovery handles `\bibliography{a,b}` and
`\addbibresource[options]{file.bib}`. Only resources present in the map are
returned; missing ones produce warnings.

Percent comments, `\verb`, `\verb*`, `\lstinline`, and `verbatim`, `verbatim*`,
`Verbatim`, `lstlisting`, `minted` and `comment` environments are masked without
shifting positions. Common command/primitive definitions are skipped. Source
after a literal `\end{document}` is inactive. Unknown commands are tolerated.
This is a literal source locator, not a full TeX interpreter: custom citation
macros, conditionals, catcode changes, package-specific multi-cite grammars and
expansion-dependent paths are not evaluated. An empty warnings list does not
establish complete coverage of arbitrary TeX programs.

## Locations and context

Each occurrence has `key`, `command` (including a star), `file`, `line`, `column`,
`commandSpan`, `argumentSpan`, `keySpan`, `keyLocation`, `sentence` and
`sentenceTruncated`. `argumentSpan` includes a key-list group and its local notes.
`inText` is false for `nocite`; its `wildcard` occurrence (`*`) is not a literal
bibliography key and cannot be renamed. Builders must preserve that wildcard.
`line`/`column` point to the command's backslash; keys within one command share
that location. `keyLocation` points to the individual key. Positions are one-based
UTF-16 columns; spans are half-open UTF-16 offsets into the unchanged original
text. LF, CRLF and CR are supported. Results are grouped by physical file in
discovery order, with source order within each file; they are not an expanded
TeX execution trace.

Sentence context is file-local. A deterministic punctuation/paragraph/heading
heuristic joins wrapped lines and replaces the current command with `[CITATION]`.
Other citation commands retain their literal text. Common abbreviations and
decimal numbers are retained. At most 4,000 characters on each side are included;
`sentenceTruncated` discloses clipping. This heuristic is not linguistic or
cross-file sentence-boundary ground truth.

## Immutable edits

`replaceKey(project, occurrence, replacement)` changes only the selected key's
span. `removeKey(project, occurrence)` removes that key and one adjacent comma,
preserving other whitespace/comments. Removing a command's final key removes the
whole command, including its optional notes, and preserves surrounding source.
In a plural command, removing a group's final key removes only that group/local
notes while other groups remain; removing the final group removes the command.
Neither operation changes other occurrences of the same key or bibliography
entries. Replacement tokens cannot inject TeX or extra keys; duplicate keys in
the same command are rejected. Both operations return a new `Result`, re-running
location with updated spans. Use occurrences from the latest project; stale
locations return `NOT_FOUND`. No files are written.

Known malformed arguments/verbatim return typed errors with static messages and
file/line/column. Limits are 1,000 map files, 2 MiB UTF-8 per source, 20 MiB total,
256 argument nesting, include depth 64, 10,000 citation keys and 1,000 warnings.
Limits fail explicitly rather than silently discarding the rest of the project.

## Validation scope

Tests verify every citation location in both shared RC-03 fixture projects and
edits to every fixture occurrence, as well as grammar, include, warning, context,
stale-location and resource-boundary behavior. Fixtures come unchanged from the
now-merged PR #119. The locator's own peer review remains required.

An additional local diagnostic read the five cached public development sources
previously used for RC-07 acceptance: 2608.10602v1, 2608.12689v1, 2608.15054v1,
2608.18656v1 and 2608.19857v2. They returned 94, 80, 64, 80 and 54 literal citation
occurrences respectively. After the review fix, the first source also produces an
`UNLOCATED_CITATION` warning for a citation-like command; the other four have no
warnings. Blinding must inspect/refuse that warning instead of treating the paper
as fully covered. These counts are not an independent recall/quality assessment.
Sources/logs remain ignored under `.tools/`;
no held-out sources/labels were read. RC-11's final ten built development-paper
acceptance remains separate and requires RC-06. No model/benchmark quality claim.
