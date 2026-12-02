# Citation audit

RAi separates publication identity, support for the claim and completeness of
attribution. The audit works on one selected LaTeX root and its reachable literal
includes. It finds proposed gaps, verifies candidate references and previews
coordinated citation and bibliography edits. It performs no TeX execution.

## Standards survey

The confirmed venue instructions and the shipped class and bibliography style
control the output. Pin the venue/template version before enabling previews.
Keep author identities, publication date, source type, DOI, eprint identifier
and version as data. Applying a style must not alter those facts.

| Decision                                  | APA 7                                                                                                                                            | IEEE                                                                                                       | ACM                                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| In-text form                              | Surname and year. Use the group name for a credited organization. Two authors use both names and three or more usually use the first plus et al. | Bracketed reference number. Repeated cites use the same number. Locators can accompany the number.         | Confirm numeric or author–year in the venue's template. Use its sorting, labels and grouping.               |
| Missing creator                           | Use the title in the author position. Use Anonymous only for a work signed that way.                                                             | Check the source itself and the source-type example. An organization may be the credited author.           | Use the appropriate type and role in the venue template. Do not guess a personal author from the publisher. |
| Missing date or title                     | Use n.d. for an unknown date. Describe an untitled item in brackets. Combine the fallbacks if both are missing.                                  | Check journal records and the online/early-access rule. Omit only what the applicable source form permits. | Check the subtype's required and optional fields. Use a venue-reviewed fallback or leave it for review.     |
| Journal and conference items              | Identify the article and journal or proceedings. Include the applicable volume, issue, page range or article number and DOI.                     | Select journal, early-access or proceedings form and use the corresponding publication details.            | Distinguish paginated and article-numbered proceedings. Inspect the venue's required proceedings fields.    |
| Preprint, data, software, reports and web | Use the actual version and type. Prefer the DOI when applicable, and use a retrieval date only for the applicable changing content.              | Use the source-specific form, including IEEE's preprint, dataset, report, software and website examples.   | Follow the venue's type-specific examples and keep article, archive and release identifiers distinct.       |
| Quotations and borrowed material          | Include a page or suitable alternative locator for a direct quote. Check attribution and reuse rules for figures.                                | Use the applicable page, section or other source locator. Check reuse permissions independently.           | Preserve exact passage/figure locators and consult the venue's attribution and rights instructions.         |

For example, an APA source titled _Lab notes_, with a known source but no author
or date, can use the title and n.d. in both forms. IEEE assigns a citation number
and uses an appropriate source-type entry. An APA personal communication goes in
text only when that exception applies. An unavailable lookup is an evidence
limitation, never grounds to claim a bibliographic fact is absent.

Official references:

- [APA reference examples](https://apastyle.apa.org/style-grammar-guidelines/references/examples)
  and [missing reference information](https://apastyle.apa.org/style-grammar-guidelines/references/missing-information).
- [IEEE Reference Guide](https://journals.ieeeauthorcenter.ieee.org/wp-content/uploads/sites/7/IEEE_Reference_Guide.pdf).
- [ACM author template instructions](https://authors.acm.org/binaries/content/assets/publications/taps/acm_master_article_template_instructions.pdf)
  and [ACM Hypertext source-type examples](https://ht.acm.org/ht2026/open-calls/submission-instructions/reference-styles-for-acm-papers/).

## Confirmed 2608.19857v2 development template

The initial development smoke uses the round author–year setup shipped with
the approved arXiv revision. Before configuring the profile, the trusted
operator freezes the authorized TeX inputs and checks the template artifacts:

| Shipped file          | SHA-256                                                            |
| --------------------- | ------------------------------------------------------------------ |
| `fairmeta.cls`        | `a4f1c98255bd0ac51a68559b7472aba947ea22823f80ca40290864bc51fe1603` |
| `assets/plainnat.bst` | `cda3c943b0cff4f3e73e14379df98226ca191775529a6a8407748b4276907c71` |

Configure the existing server-owned template in both smoke conditions:

```json
{
  "id": "fairmeta-plainnat-2608.19857v2-1",
  "citationCommand": "citep",
  "punctuation": "before",
  "required": ["authors", "year"]
}
```

The formatter checks the literal class and style declarations in `paper.tex`
and the sole linked `references.bib`. It leaves the class/style hash check to
the trusted operator because the review input carries TeX and BibTeX bytes.
The profile uses parenthetical placement immediately before simple sentence
punctuation. Clause spans and changes to narrative wording need author review.
A matched existing entry keeps its key and bytes. New entries require a verified
title, credited authors and year, with a journal or proceedings title where
applicable. Missing values remain unresolved. A new preprint requires an exact
arXiv version. BibTeX keeps the observed DOI and eprint, and the versioned URL
keeps the revision visible in the shipped style.

This configuration is for one development smoke. The formatter only previews
source edits and runs no TeX or BibTeX. Venue compliance and citation support are
evaluated separately. [Agreed smoke scope](https://github.com/Jiany-S/RAi/issues/145#issuecomment-7241320636).
[Natbib reference](https://www.ctan.org/tex-archive/macros/latex/contrib/natbib/).

## Local tool host

Create `createCitationAuditServer({ draft, dependencies, template })` from
`src/mcp/tools/citation-audit.ts` for an authorized draft. Connect its MCP server
to the host's transport. The host supplies a selected source map, shared per-paper
model/ledger, resolver configuration and cache. The session returns a revision
hash. Pass it with every tool call. There is no shared deployment or account
authorization in this module.

1. `scan_citation_gaps({ revision })` classifies claims using paragraph context and
   in-text citation links, with bounded excerpts from neighboring paragraphs and
   short bibliography labels. Exact string matches bind findings to draft spans. It
   reports partial coverage on unsupported syntax warnings, bounds, invalid model
   output and failed or stopped calls. A scan uses up to 500 assessed paragraphs.
2. `find_source_evidence({ revision, claimId, searchTerms? })` verifies candidates
   through the existing resolver and matcher. The host can supply bibliography
   entries, a selected Zotero BibTeX export, or metadata for shared links. An
   enabled discovery adapter receives only explicit search terms. Five candidate
   checks and two hops bound a source trace. Evidence scope, access issues and
   support are separate. A publisher abstract may verify a narrow claim, while
   an original-attribution preview requires a passage identified as primary evidence.
3. `format_citation({ revision, claimId, evidenceId, templateId })` previews
   source edits against the trusted venue settings. It uses the template's LaTeX
   command and punctuation placement, not hard-coded display numbers. A supported
   claim and verified identifier are required. Complex insertion points, unknown
   entry types and incomplete required fields go to review. The host can require
   type-specific fields such as journal volume and pages for both reused and new
   entries. The initial formatter handles plain sentence-end anchors. It will not rewrite a compound claim,
   decide permissions or change the source files.

The host records rejections through `rejectSuggestion`. After the researcher
accepts and applies a preview, the host passes the new snapshot to `updateDraft`
and calls the scan for that revision. Previous evidence IDs are stale. The scan
reports new, remaining and resolved findings and conservatively keeps unchecked
or ambiguous findings open across revisions. It reports a previous finding as
resolved only after an assessed paragraph gains a citation and the scan no longer
flags the claim. Rejections are scoped to unchanged claim context and
source evidence for this review session.

Passages are supplied by the authorized host and bound to a DOI or a versioned
arXiv ID and a locator. Original-source tracing uses explicitly mapped reference
markers from the inspected passage. General PDF/HTML extraction, bibliography
mapping from arbitrary publisher layouts and automatic primary-source role
classification are follow-up work. Restricted materials require authorization
for both selection and processing. A browser extension and local history
experiment are separate optional work.

## Evaluation handoff

Use unmarked masks to score exact recovery and independently reviewed natural
gaps and controls to score detection. Keep original attribution, exact wording,
valid alternate evidence, access failures and formatting in separate columns.
Run prompt-only and tool-enabled configurations on paired cases and report
reviewer time and decisions on an approved real draft. Offline tests exercise the
engineering behavior with synthetic replies and recorded-shaped records. Real
quality scoring, the confirmed venue and the approved real-draft pilot require the
team's evaluation choices and evidence.

Run the engineering smoke test with the repo's pinned Node and pnpm versions:

```sh
pnpm exec vitest run --project unit tests/unit/reference-check/citation-audit.test.ts
```

The smoke test uses an in-memory MCP connection and synthetic model and resolver
responses. It checks tool discovery, one coordinated citation insertion, rejection
and rescan behavior, and an indirect citation. It needs no provider credentials.

For each development example, record the paper and revision, exact claim location,
gap type or control label, accepted source versions, and passage or locator that
supports the wording. For a masked example, record the removed source separately
from other acceptable sources. For natural gaps, record why attribution is needed
and document disagreements before freezing the cases. Keep draft text and hidden
answers outside Git. Score detection over claims, support over inspected suggestions,
and formatting over eligible verified records. Report abstentions and access
failures alongside the score denominators. Match the experiment configurations on
draft revisions and record the model, venue, sources enabled and run budget.
