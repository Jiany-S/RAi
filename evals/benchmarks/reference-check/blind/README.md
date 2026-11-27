# Blinding and scrambling (RC-05)

`blindPaper(files, manifest, options)` takes the output of `injectPaper` (RC-04):
the injected sources and their `V0` gold manifest. It returns the blinded sources,
a `V2` gold manifest, the key map and a report. It is pure and seeded: the same
input and seed give the same bytes.

```
pnpm test:unit -- reference-check/blind
```

The key map and both manifests are gold material. The builder (RC-06) writes them
outside the directory a system is given.

## Steps, in this order

| Step        | What it does                                                                                                                                                                                                                                                                                                            |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B4 strip    | Keeps the TeX files the root reaches, the `.bib` files it references and `.sty`, `.cls`, `.bst` files. Everything else is dropped, including `.bbl` and `.aux`. Removes `%` comments, `comment` environments and simple `\iffalse ... \fi` blocks. A `%` that ends a line of code stays, because it suppresses a space. |
| B2 identity | Replaces the title and authors with placeholders. Removes affiliations, emails, thanks and acknowledgements. Replaces links to code hosts and the paper's own arXiv ID. A title given through a macro (`\title{\paperTitle}`) has the macro body replaced.                                                              |
| B3 scramble | Takes 30% of the cited entries that carry no injected error. Cuts the title to its first 3 words or drops it, replaces one author surname, shifts the year by 1. Each becomes a `repair-target` item with the original fields as gold.                                                                                  |
| B1 keys     | Renames every key to `r001`, `r002`, ... in a seeded order: all entries (including shadowed duplicates), key lists such as `crossref`, and every located citation. Rewrites each `.bib` with entries sorted by the new key. Text between entries and `@comment` blocks are dropped; `@string` and `@preamble` stay.     |

B1 also writes every entry in one layout: lower-case field names, two-space
indent, braces around each literal value on one line, and a fixed field order
(authors, title, venue, year, then the rest by name). Entries added by injection
would otherwise stand out by their formatting. Macros and concatenations keep
their expression.

B3 takes its new surnames from the `names` option: family names of other papers'
authors (`poolNames` of the injection pool), never one the entry already has and
never one that makes a real full name. Without it, or with too few parts, the
template list in `inject/fabricate.ts` is used.

B4 runs first because comments hold old keys, old titles and other author blocks.
B1 runs last so earlier steps still see readable keys.

## The manifest

No position is computed by hand. Entry items are followed by key and read from a
fresh parse. E1 and E4 are found by their key, which is cited once. An E3 item is
followed by the offset of its key through every edit of every step. If a removed
block (acknowledgements, a comment) contained an item, the paper is refused.

A scrambled entry stops being a control and becomes a `repair-target`. Errors keep
their IDs from `V0`.

## Refusals

A paper that cannot be blinded safely gets a typed error, not a leaky output.

| Code                                               | Meaning                                                                                                                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UNLOCATED_CITATION`                               | A command named like a citation that the locator cannot read may hold old keys. `\citestyle`, `\setcitestyle`, `\bibliographystyle`, `\citeindextrue` and `\citeindexfalse` are known not to.                                         |
| `KEY_LEAK`                                         | After renaming, an original key is still an entry key, a cited key, a token in a key-list field or in the braces of a command named like a citation, or an author-year key such as `yuan2024survey` occurs anywhere as a whole token. |
| `TITLE_LEAK`                                       | The title string is still in a TeX file.                                                                                                                                                                                              |
| `ITEM_REMOVED`                                     | A gold item was inside removed text.                                                                                                                                                                                                  |
| `KEY_NAMESPACE_TAKEN`                              | The paper already uses a key such as `r001`.                                                                                                                                                                                          |
| `NOT_V0`, `MANIFEST_MISMATCH`, `LOCATE_*`, `BIB_*` | Wrong or unreadable input.                                                                                                                                                                                                            |

## What the report flags for a human

- `keyLikeWords`: original keys that are also ordinary words in the text, for
  example a key `TinyLlama` in a paper about that model. A plain search for old
  keys would fail on these; they are not leaks of the key map.
- `titleWordsInText`: the title's words occur in a sentence in another case.
- `unhandledIdentity`: commands named like identity (`author`, `title`, `affil`,
  `email`, ...) that no rule covers. Check these by hand before trusting the paper.
- `removedCitations`: citations that went away with removed blocks.

## Not covered

- Author blocks of venue styles are handled through the standard commands. A style
  with its own macros shows up in `unhandledIdentity`.
- Names inside the body text (for example "our earlier system X") are not removed.
- Identifiers on a scrambled entry (DOI, URL, arXiv ID) are left in place, so such
  an entry can still be repaired by an identifier lookup.
- Figures and other binary files are not part of the input map.
- Support files (`.sty`, `.cls`, `.bst`) are copied as they are.
- **Known limits.** The support-file check skips macro bodies that wrap a name
  in `\begin{...}...\end{...}` or end it with `\relax`. For example,
  `\newcommand{\firstAuthor}{\begin{tabular}{c}Jo Smith\end{tabular}}`
  passes this check. Skipping these bodies avoids false refusals for standard
  class files such as IEEEtran and llncs.
  A single-word name macro such as `\newcommand{\me}{Smith}` also passes
  this check.
