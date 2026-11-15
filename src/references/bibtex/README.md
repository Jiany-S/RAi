# RC-07 lossless BibTeX editing

`parse(text)` returns `{ok:true, document}` or `{ok:false,error}` with a static
typed code/message and one-based line/column. Spans are half-open UTF-16 string
offsets, matching `String.slice`; errors also report that offset. No HTTP,
filesystem, model SDK, TeX execution or third-party parsing dependency is used.
`write(document)` returns the original text exactly, including Unicode, whitespace,
comments and CRLF. Callers must preserve the input encoding when converting bytes.
`entries` and each entry's `fields` expose the first occurrence of each key/name.
Later duplicates are preserved in `allEntries`/`allFields`, with located
`DUPLICATE_ENTRY`/`DUPLICATE_FIELD` document warnings; untouched writes retain all
bytes. Editors by key target the first entry/field. Removing it can make a later
duplicate effective. Blinding must inspect the raw collections or refuse warnings,
so shadowed keys/values cannot silently escape transformation.

The document contains entries with lowercase type/original key, entry/key spans, and fields
with name/value spans, a separate optional comma span and original `expression`. `@string`, `@comment`
and `@preamble` are preserved as directives. String macros and concatenation are
not evaluated or normalized. Names/types are compared without changing raw text.

Editors return a new ParseResult, leaving the input document untouched:
`setField(doc,key,name,expression)`, `removeField(doc,key,name)`,
`renameKey(doc,key,replacement)`, `addEntry(doc,oneEntrySource)` and
`removeEntry(doc,key)`. A setField expression is native BibTeX syntax, e.g.
`'2026'`, `'{New title}'`, or `'conf # { 2026}'`; it is validated as one complete
value to prevent injecting other fields/entries. Insertion adds required commas;
removal preserves surrounding unrelated bytes. Renaming never changes citations
or value text; RC-08 owns citation-key edits in LaTeX. Removed entries retain the
surrounding whitespace/comments. Invalid edits and renaming collisions fail
explicitly. Field names include biblatex's `author+an` form. Percent starts a line
comment outside values (including at top level), a deliberate convention differing
from BibTeX's handling of top-level `%` text. Limits: 2 MiB UTF-8 source, 256 nested
braces, 20,000 raw entries/directives, 4,096 raw fields per entry and 1,000 duplicate
warnings. Syntactically malformed keys remain hard errors.

Synthetic grammar/edit tests are engineering evidence. On 2026-11-15, both RC-03
fixture bibliographies from PR #119 (`0b94000`) passed byte-identical round trips
and all five edit operations preserved other entries. Five public development
sources from PR #120's proposed manifest (`9f62e5d`) also passed byte-identical
UTF-8 round trips and field edits confined to the original value span:

| arXiv version | Bibliography in source archive | Entries |
| ------------- | ------------------------------ | ------: |
| 2608.10602v1  | sample-base.bib                |      65 |
| 2608.12689v1  | references.bib                 |      72 |
| 2608.15054v1  | ref.bib                        |      86 |
| 2608.18656v1  | sample-base.bib                |     166 |
| 2608.19857v2  | references.bib                 |      55 |

These were local acceptance checks against implementation `76519ad`, not network
tests in CI or model/benchmark quality evidence. Sources and SHA-256 records remain
under ignored `.tools/reference-check/`; no paper sources are committed and no
held-out sources or labels were inspected. RC-04's owner must still review this
API before merge, as required by #82. This does not approve PR #120's corpus or
waive its outstanding review findings.
