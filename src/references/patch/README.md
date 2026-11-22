# RC-24 accepted-verdict patch writer

`buildPatch({ sources, accepted, root? })` returns either `{ ok: false, error }`
or `{ ok: true, patch, proposedSources, report, reportJson }`. `sources` maps
project-relative POSIX paths to original text. `accepted` is an explicit caller
selection of RC-03 `Verdict` objects; this module never accepts a whole system run,
chooses verdicts, applies a confidence threshold, or infers approval.

The implementation has no filesystem, process, network, model or TeX execution
calls. It snapshots the source map, uses RC-07's immutable BibTeX editors and
RC-08's immutable occurrence editors, and returns text artifacts. It never writes
the input folder. A CLI must save `patch` and `reportJson` to a separately chosen
output folder; this module supplies no automatic apply operation.

```ts
import { buildPatch } from './index.js';

const result = buildPatch({ sources, accepted, root: 'main.tex' });
if (!result.ok) throw new Error(result.error.message);
// Review result.patch and result.reportJson; original sources are unchanged.
```

## Repair behavior

- `restore-fields` resolves a unique visible bibliography entry by `citeKey`.
  Values are **literal BibTeX content** wrapped in one brace expression and
  validated by RC-07 `setField`. Capitalization groups, TeX accents, corporate
  author groups and identifier underscores are retained. Values are not raw
  assignment expressions: syntax that escapes the field is rejected. `null`
  removes a field with `removeField`; an already absent field is a no-op.
- `replace-key` requires a `.tex` location and changes that one occurrence with
  `replaceKey`. The replacement key must resolve to a unique existing visible
  bibliography entry. It does not rename or delete the old entry.
- `remove` removes the addressed `.tex` occurrence with `removeKey`, and the
  bibliography entry with `removeEntry`. Every other use must also be explicitly
  removed or replaced in the batch. Without a `.tex` location, deletion is allowed
  only for an uncited entry. A `nocite` wildcard blocks removal conservatively.
  Surviving bibliography relationships (`crossref`, `xref`, `xdata`, `related`,
  `entryset`) must not refer to the deleted key. Unsupported relationship
  expressions require review; a dependent entry may be removed in the same batch.
  Removing entries with `ids` aliases requires review because this module does
  not resolve alias-based citations.
- A null fix or `none` produces no edit and remains counted in the report.
  `ok`, `skipped` and `unresolved` cannot carry an applied repair.

Locations bind to the **original** input, before any repair. `.tex` locations
identify the command's backslash using RC-08's one-based UTF-16 line/column, plus
the verdict's original key. `.bib` locations identify the entry's `@`. A location
must select exactly one target. Repeating the same key within one command is
ambiguous under RC-03's location contract and is refused. A `.tex` location on a
metadata repair also verifies the original citation. Multiple roots require an
explicit `root`; BibTeX-only projects support entry repairs without a TeX root.

All repairs are planned before edits. Conflicting fields, duplicate verdicts,
multiple actions on one citation, stale targets, duplicate BibTeX warnings,
ambiguous keys across visible bibliographies, and any RC-08 inspection warning
fail the complete batch. TeX edits proceed from later to earlier offsets using
freshly located spans so earlier locations remain valid. Failures return no
partial patch, proposed files or report. A batch can still be refused by an editor
if an intermediate key replacement would duplicate a key in the same command.

## Patch and report

The artifact is one deterministic unified diff over changed `.bib` and `.tex`
files, sorted by path, with one hunk per file. Unchanged lines between distant
edits remain context when the bounded line diff can align them. Each hunk has a
preceding `# RC24` comment block, outside the source change, containing the
applicable accepted verdicts, quoted evidence with sources, confidence (the
unchanged RC-03 `probability`, including `null`), and index records. Empty evidence
or record arrays stay empty. JSON escaping keeps evidence on inert comment lines;
evidence is never injected into the proposed BibTeX/TeX files.

`reportJson` is a newline-terminated JSON serialization of `report`, with counts
for all seven RC-03 verdict labels, accepted-decision count, changed paths, and a
per-decision list of changed paths. An accepted no-op has an empty path list.

Apply a reviewed artifact to a **separate copy** with Git newline conversion
disabled, including on Windows:

```sh
git -c core.autocrlf=false apply --check changes.patch
git -c core.autocrlf=false apply --whitespace=nowarn changes.patch
```

Source strings preserve their existing UTF-8 encoding, BOM, Unicode, newline
convention and final-newline state when encoded as UTF-8 again. File readers must
decode UTF-8 strictly before calling this module; invalid bytes already replaced
by a decoder cannot be recovered. There is no normalization or TeX compilation.
Literal repair content remains untrusted proposed source for human review;
structural BibTeX validation does not certify that TeX commands are safe to run.

## Bounds and integration gates

Limits are 1,000 source files, 2 MiB per source, 20 MiB total, 1,000 accepted
verdicts / 4 MiB serialized verdict data, 100,000 LF records per changed file, and
64 MiB patch text, in addition to RC-07/08 limits. The Myers diff stops at edit
distance 256 and falls back to replacing its changed region; it does not allocate
an unbounded edit matrix. Paths must satisfy RC-03's relative-path contract and
exclude controls, colons, `.git` components and case-only collisions.

The runtime imports the authoritative RC-03 schema from `src/references/schema`.
The former evaluation import path re-exports the same objects without validation
changes. That mechanical relocation needs the contract owner's review.

This branch stacks proposed RC-07 and RC-08 APIs. Their review/merge gates remain.
The locator's documented literal-TeX limitations apply: an empty warning list is
not proof of complete arbitrary-macro or conditional coverage. This module makes
no metadata correctness, benchmark accuracy, held-out evaluation or model quality
claim. CLI wiring, file loading/output, approval selection and safe application
remain caller responsibilities.

Entry removal refuses any supplied TeX file outside the selected root's reachable
files (UNSAFE_PROJECT). This conservatively prevents deleting a shared entry
still used by another root or uninspected source. Metadata-only edits retain
their existing behavior; no additional source is silently discarded.
