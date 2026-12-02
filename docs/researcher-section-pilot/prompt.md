# Native ChatGPT prompts

## Common prompt for both chats

> Review the selected section of my unfinished LaTeX manuscript. The section is in
> `<file>`, lines `<first>` through `<last>` inclusive. Use surrounding paragraphs for context.
> The original TeX, bibliography and permitted source materials are attached. Use only the
> supplied source set and its identified versions. Review each whole paragraph in the selected
> section. You may read nearby material for attribution, but changes should stay in the selected
> prose and its bibliography.
>
> Look for missing credit, citation placement, incorrect attribution, or an important claim
> that the permitted evidence fails to support. Preserve the authors' own results, common
> knowledge, valid synthesis, continuing attribution, and legitimate secondary citation.
> Separate clauses when only one part can be supported. Match the source to the claim's
> metric, conditions, population, and scope. One example may establish existence. It does
> not establish prevalence or a universal guarantee. If an abstract lacks evidence, report
> that limitation without claiming the full paper lacks it.
>
> For each material item, give the exact claim and location, whether you propose a change or
> leave the issue unresolved, the reason, the inspected passage and its source/version/scope,
> and the exact TeX change and matching BibTeX entry if you have a supported proposal. Preserve
> prose and valid references wherever possible. State the paragraphs assessed or unassessed
> and any missing sources, limitations or unresolved clauses. If evidence is insufficient,
> say what is missing instead of inventing a reference. Return the proposed files or precise
> edits that can be applied to a copy of the original.

## Append only in the RAi-enabled chat

> Use RAi's current owned project `<project id>`, snapshot `<snapshot id>`. Open review with
> `selection: { "file": "<file>", "startLine": <first>, "endLine": <last> }`. Record each
> issued paragraph in one sweep, inspect only evidence needed for material findings, and
> preview exact supported proposals. If the public adapter is authorized, use only identifiers
> or titles from the supplied set. Keep unresolved items in the report. Save the report,
> indicate partial coverage if work stopped, and return the signed-in review link. I will
> inspect the evidence, record any decisions and download the files myself.
