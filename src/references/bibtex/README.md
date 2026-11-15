# RC-07 lossless BibTeX editing

`parse(text)` returns `{ok:true, document}` or `{ok:false,error}` with a static
typed code/message and one-based line/column. Spans are half-open UTF-16 string
offsets, matching `String.slice`; errors also report that offset. No HTTP,
filesystem, model SDK, TeX execution or third-party parsing dependency is used.
`write(document)` returns the original text exactly, including Unicode, whitespace,
comments and CRLF. Callers must preserve the input encoding when converting bytes.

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
surrounding whitespace/comments. Duplicate keys/fields and invalid edits fail
explicitly. Limits: 2 MiB UTF-8 source, 256 nested braces, 20,000 entries/directives
and 4,096 fields per entry.

Synthetic grammar/edit tests are engineering evidence. Acceptance on RC-03's two
shared fixture projects and five approved real `.bib` files remains pending those
inputs from Jad; no real paper sources are committed or silently downloaded here.
RC-04's owner must review this API before merge, as required by #82.
