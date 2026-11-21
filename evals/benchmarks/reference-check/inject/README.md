# Error injection (RC-04)

`injectPaper(sources, options)` takes one paper as a path-to-text map and returns
the edited sources, a `V0` gold manifest and a report. It is pure: no filesystem,
network, clock or unseeded randomness. The same sources, options and seed give the
same bytes.

```
pnpm test:unit -- reference-check/inject
pnpm exec tsx evals/benchmarks/reference-check/inject/cli.ts \
  --paper tests/unit/reference-check/fixtures/paper-a --seed 7 \
  --pool tests/unit/reference-check/fixtures/paper-b \
  --out .tools/reference-check/injected/paper-a
```

The command writes the text sources, `gold.json` and `report.json`. Figures and
other binary files are not copied. `--pool` names another paper's directory and
may be repeated; without it no E4 error is injected.

## What is injected

| Kind              | Edit                                                                    | Location in the manifest       | Gold repair      |
| ----------------- | ----------------------------------------------------------------------- | ------------------------------ | ---------------- |
| E1 fabricated     | New entry from templates, cited beside an existing key                  | The new key in the `.tex`      | `remove`         |
| E2 wrong metadata | One field of a cited entry: authors, year, title, venue or DOI/arXiv ID | The entry in the `.bib`        | `restore-fields` |
| E3 misplaced      | One cite key replaced by another cited key of the same paper            | The replaced key in the `.tex` | `replace-key`    |
| E4 irrelevant     | A real entry from another paper, cited beside an existing key           | The new key in the `.tex`      | `remove`         |
| control           | Nothing                                                                 | The entry in the `.bib`        | `none`           |

Bibliography edits go through the RC-07 parser. Citation edits use the RC-08
locations; E3 uses `replaceKey`. The locator has no insert operation, so E1 and E4
add `,key` at the exact end of an existing key's span and locate the result again.
No edit uses a regular expression over the sources.

## Limits

- 8 to 12 errors per paper, drawn from the seed, split 20/35/30/15 across
  E1/E2/E3/E4 by largest remainder.
- At most 20% of cited entries have their metadata changed. Only E2 changes an
  entry, so this caps E2. E1 and E4 add entries and E3 changes one citation.
- One error per sentence. An E2 error blocks every sentence that cites its entry.
- One error per entry. Both keys of an E3 swap count as involved.
- E3 swaps in only an off-topic entry: one with a literal title that shares no
  content word (`topic.ts`) with the sentence or with the displaced entry's
  title, preferring one cited only in other sections. A site with no off-topic
  entry is skipped and the shortfall reports it.
- A year shifts by 2 to 5, never by 1, and never past 2026.
- A swapped DOI or arXiv ID comes from another paper, is used once, and is never
  one the paper already holds. No identifier ends up on two entries.
- An E1 or E4 key goes before or after its host key, by the seed.
- Author names for E1 and for an added or replaced E2 author are a family name
  of one author in the pool and a given name of another (`names.ts`), never a
  real full name from the pool or the paper and never a surname the entry
  already has. The fixed lists in `fabricate.ts` are only the fallback for a
  pool with fewer than 20 plain family or given names.
- A venue is replaced only by a listed venue that shares no content word or
  short name with the original, so "CVPR" never becomes the long CVPR name.
- Entries with a duplicate key or field, a macro or concatenated value in the
  target field, or a truncated citing sentence are never chosen.

Limits are never broken to reach the count. `report.shortfall` says what did not
fit and `report.belowMinimum` flags a paper under 8 errors. The builder (RC-06)
decides whether to drop such a paper. E2, E3, E1 and E4 are placed in turns, so a
small paper is short in every family rather than losing one.

Controls are the cited entries that no error involves. Hard controls are labelled
later (RC-26).

## Field values

The manifest stores field contents (`Long Short-Term Memory`). `bibvalue.ts`
converts to and from BibTeX expressions (`{Long Short-Term Memory}`) and keeps the
delimiter style of the original, so applying a gold repair gives back the original
bytes. The tests apply every gold repair and compare with the input.

## Not covered here

- Whether a fabricated entry happens to exist. RC-06 checks each one against the
  indexes and regenerates any that resolves.
- Whether an E4 entry is in fact relevant to its sentence. Entries already in the
  paper's bibliography are excluded by title; the RC-06 spot-check covers the rest.
- Locator warnings such as `UNLOCATED_CITATION` are passed through in the report.
  Injection continues; blinding (RC-05) must refuse such a paper.
- The fixtures have 8 cited entries, so the tests run them with relaxed limits. A
  40-entry synthetic paper covers the real limits.
