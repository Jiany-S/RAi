# Record matcher (RC-14 / #89)

`matchRecord(entry, candidate)` and `matchCandidates(entry, records)` are pure
functions over RC-09 records. They return a bounded heuristic score, classification,
per-field scores, differences, and unknown fields. This is not a calibrated
fabrication probability. No network, filesystem, vendor SDK, schema mutation or
benchmark tuning occurs here. Thresholds are engineering defaults; RC-38 must
freeze/tune them on validation only under the evaluation protocol.

Title comparison uses normalized token F1 after case, punctuation, LaTeX braces
and common accent removal. Authors use surname overlap, tolerate initials/order,
and account for `et al.` / BibTeX `others`. Year scores are 1 for equal, 0.5 for
one year apart, and 0 for larger discrepancies; tolerated publication-year drift
is still reported as a difference. Venue comparison accepts exact normalized
names or clear initialisms such as ICML. Unknown fields remain separate from
contradictions. No index absence is interpreted as fabrication.

Identity needs title (0.8) plus author (0.5) agreement, or an agreeing identifier
plus title (0.6) or author (0.5) agreement. A title alone never matches. When DOI
and arXiv are both comparable they must both agree for identifier corroboration.
Wrong identifiers can still be reported as metadata differences when independent
title/author evidence agrees. Weights: title .55, authors .25, identifiers .10,
year .05, venue .05. A `match` may have unknown fields; inspect `unknownFields`.

`referenceFromBibtex` accepts the structural subset of RC-07's parsed Entry
(`fields: [{name, expression}]`). It reads literal strings, numbers and literal
concatenation without expanding TeX or `@string` macros. Macros remain unknown.
Full TeX expansion, robust corporate-author parsing and broad venue aliases are
outside this deterministic starting comparator.

`pnpm exec vitest run --project unit reference-check/match` exercises 47 handmade
cases, including title collisions, swapped DOI, accents, abbreviations, year drift
and mutation checks. This slice builds against the proposed RC-09 record contract;
Local cross-PR acceptance used RC-07 parser `76519ad` and RC-03 fixtures `0b94000`:
both papers parsed, all 16 entries matched independently specified bibliographic
metadata, and all 16 same-title/unrelated-author candidates were rejected. This
ignored local diagnostic made no network call and is separate from this branch's
CI fixtures. Teammate contract review remains pending.

November 16 review fixes distinguish complete alphabetic accent commands from
longer formatting commands and skip BibTeX comments only between literal atoms.
Fourteen regressions retain title/author formatting, symbolic/alphabetic accents,
literal percent characters and LF/CRLF/CR comment handling. A direct local check
against RC-07 parser `745ec2b` also recovered all three commented literal titles.
