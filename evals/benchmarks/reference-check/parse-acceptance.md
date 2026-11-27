# RC-11 development parser acceptance

Recorded 2026-11-27 against RC-06 builder head `265f1e6fb7280519cd907ebe29315e8fcc034f8c`
(PR #130).
All 10 frozen development papers built, all 30 source/view inspections parsed
without error, and every inspected BibTeX file round-tripped byte-identically.
The deterministic development build lock matched a second build and the November 22 lock.

## Rerun

Requires Node 24, project dependencies, the exact-version development sources in
`.tools/reference-check/sources/<id>/`, and the reviewed RC-06 builder dependencies.

```sh
pnpm exec tsx evals/benchmarks/reference-check/build.ts --split development
pnpm exec tsx evals/benchmarks/reference-check/build.ts --split development --check
pnpm exec tsx evals/benchmarks/reference-check/parse-report.ts
pnpm exec tsx evals/benchmarks/reference-check/parse-report.ts --json
```

`--sources <directory>` and `--benchmark <directory>` override the two roots.
The scanner selects development IDs from the frozen corpus before opening any
files; it never enumerates other paper directories or reads gold manifests.
Only literal `.tex` and `.bib` inputs are decoded. Style/class macros are not
expanded, and no TeX, external resolver, model, or paid service is executed.
UTF-8 decoding is strict and retains BOMs; an undecodable project file fails
loading rather than silently changing bytes. Limits: 5,000 directory entries,
1,000 text files, 2 MiB per file, and 20 MiB text per paper/view.

## Recorded report

Entries are effective/raw counts, preserving first-wins duplicate diagnostics.
Citations count literal key occurrences (excluding the `\nocite{*}` wildcard).
Missing keys are unique keys absent from the located bibliographies. An incomplete
include/bibliography scan reports missing keys as unknown. Unsupported cite-like
macros are warnings; literal counts do not assert coverage of expanded macros.

| Paper      | View   | Bib files | Entries effective/raw | Citations | Missing keys  | Round-trip | Errors | Warnings |
| ---------- | ------ | --------: | --------------------: | --------: | ------------- | ---------- | -----: | -------: |
| 2608.10602 | source |         2 |                 77/77 |        94 | -             | pass       |      0 |        0 |
| 2608.10602 | v0     |         2 |                 80/80 |        97 | -             | pass       |      0 |        0 |
| 2608.10602 | v2     |         1 |                 68/68 |        97 | -             | pass       |      0 |        0 |
| 2608.12689 | source |         1 |                 72/72 |        80 | -             | pass       |      0 |        0 |
| 2608.12689 | v0     |         1 |                 75/75 |        83 | -             | pass       |      0 |        0 |
| 2608.12689 | v2     |         1 |                 75/75 |        83 | -             | pass       |      0 |        0 |
| 2608.15054 | source |         1 |                 86/86 |        64 | "Spectralgpt" | pass       |      0 |        0 |
| 2608.15054 | v0     |         1 |                 89/89 |        67 | "Spectralgpt" | pass       |      0 |        0 |
| 2608.15054 | v2     |         1 |                 89/89 |        67 | "r006"        | pass       |      0 |        0 |
| 2608.18656 | source |         1 |               166/166 |        80 | -             | pass       |      0 |        0 |
| 2608.18656 | v0     |         1 |               170/170 |        84 | -             | pass       |      0 |        0 |
| 2608.18656 | v2     |         1 |               170/170 |        84 | -             | pass       |      0 |        0 |
| 2608.19857 | source |         1 |                 55/55 |        54 | -             | pass       |      0 |        0 |
| 2608.19857 | v0     |         1 |                 58/58 |        57 | -             | pass       |      0 |        0 |
| 2608.19857 | v2     |         1 |                 58/58 |        57 | -             | pass       |      0 |        0 |
| 2608.28052 | source |         1 |                 86/86 |        54 | -             | pass       |      0 |        0 |
| 2608.28052 | v0     |         1 |                 89/89 |        57 | -             | pass       |      0 |        0 |
| 2608.28052 | v2     |         1 |                 89/89 |        57 | -             | pass       |      0 |        0 |
| 2608.31046 | source |         1 |                 49/49 |        80 | -             | pass       |      0 |        0 |
| 2608.31046 | v0     |         1 |                 52/52 |        83 | -             | pass       |      0 |        0 |
| 2608.31046 | v2     |         1 |                 52/52 |        83 | -             | pass       |      0 |        0 |
| 2609.01188 | source |         1 |                 90/90 |        84 | -             | pass       |      0 |        0 |
| 2609.01188 | v0     |         1 |                 94/94 |        88 | -             | pass       |      0 |        0 |
| 2609.01188 | v2     |         1 |                 94/94 |        88 | -             | pass       |      0 |        0 |
| 2609.07780 | source |         1 |               102/102 |        59 | -             | pass       |      0 |        0 |
| 2609.07780 | v0     |         1 |               106/106 |        63 | -             | pass       |      0 |        0 |
| 2609.07780 | v2     |         1 |               106/106 |        63 | -             | pass       |      0 |        0 |
| 2609.09656 | source |         1 |                 58/58 |        64 | -             | pass       |      0 |        0 |
| 2609.09656 | v0     |         1 |                 61/61 |        67 | -             | pass       |      0 |        0 |
| 2609.09656 | v2     |         1 |                 61/61 |        67 | -             | pass       |      0 |        0 |

Engineering acceptance: PASS. Literal parsing and byte round-trip do not establish citation coverage or benchmark quality.

## Remaining findings and review gates

- No parser failures remain on these development inputs. This does not establish
  performance on validation or held-out papers.
- Original paper `2608.15054v1` cites `Spectralgpt`, absent from its bibliography.
  The same original defect persists in v0 and as `r006` in v2. RC-06 PR #130
  already tracks this source-data flag. It is not a parser exception or a newly
  injected error; the source is left unchanged.
- `2608.10602` has 80 entries in v0 and 68 in v2 because the latter removes
  unused source files. Each surviving bibliography independently round-trips;
  byte identity is measured against each view's own input, not between views.
- The returned 30-row Codex-assisted review applies only to the earlier builder
  `e27e072`; it was independent of Jad's answers, not independent human expert
  labeling. Jad later supplied specific full-text/context findings for the five
  uncertain E3 cases; those support provisional agreement based on his reported
  checks, not an independently repeated full-text verification. Four E1 items
  remain unverified: Crossref answered 20/20 fabricated-title queries; OpenAlex
  answered 16/20 with four rate-limited; the remaining required indexes were not
  checked. Do not call that complete absence evidence or 30/30 confirmed errors.
  The latest builder changes author generation and scrambling. The old answered
  sheet is preserved; its answers are not relabeled as a new quality review of
  changed gold. This run checks parsing and byte preservation only.
- Parser/locator and RC-06 dependency review/merge gates remain open. This evidence
  does not approve those PRs or establish model or benchmark quality.

## Capture provenance

Corpus file SHA-256: `3abbdca68d16ce1be067478371431643434dc549a0319710938569c0248e0965`.
Development build lock SHA-256: `59f9911dc5bad7c7f00eedcdf98862b85e969863b07961255909c3dd1656a516`.
Archive hashes below identify the captured bytes, not publisher signatures.
Five archives came from the prior exact-version cache; five were downloaded from
official arXiv exact-version source endpoints. Sources, archives, generated views,
gold labels, and review sheets stay local under ignored `.tools/`.

| Paper      | Version | Captured archive SHA-256                                           |
| ---------- | ------: | ------------------------------------------------------------------ |
| 2608.10602 |       1 | `73781b368e3c6daeeeac0531266de7c77f14a864154c156c570aaebe880d95e1` |
| 2608.12689 |       1 | `42a1c3f1b2da9a4465e103aa8faee06466fbefd236b3089047163192c212fb2d` |
| 2608.15054 |       1 | `880183dd9df0c7835e4402171e7664f5651be91379a5f8020b7203dc70508bd1` |
| 2608.18656 |       1 | `160318433789aec41d8802c0cdbd2d6dc54aec0fa646f7d2450143870bd61417` |
| 2608.19857 |       2 | `cf0775d464b85aa390a5215d7b02cc091c98d0548ec00d7e86a0159313a64bdd` |
| 2608.28052 |       1 | `2c824cded3ee3ecd892f5ad31a0241dc384c8274057c398be547b66fdb45bb01` |
| 2608.31046 |       2 | `8d1a496521c20e09f62177d072c178900726b0550b4bca05febf7f7d586a9e46` |
| 2609.01188 |       1 | `dbe5ab01d52a784a5f9c1326f192f43b1c94f4ec7db31521f1fbffc5f270c198` |
| 2609.07780 |       2 | `6856fd95651a76065e9d46a1ad916bbdaadf182854ce1fa22dea536f7551d8ec` |
| 2609.09656 |       2 | `e3ea38742c69c5d4122ae920bbb14ecacf63d4c4e29b9a582c32980ac3165a43` |
