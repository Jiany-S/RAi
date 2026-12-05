# Native review reading hierarchy

This focused design slice starts at `365177d50e10bb932cd4005b68fc80ee68661f1b`.
It improves how a finding is read without changing who can decide, the meaning of
`canAccept`, source-generation/version checks, quote validation, or accepted-only
export. PDF rendering is deferred; the exact inspected text and page locator remain
available.

The reading order is a human finding title, **Why this needs attention** explicitly
labelled as ChatGPT's explanation, exact manuscript and source passages, the separate
ChatGPT support assessment, evidence limits, and the proposed edit with decision
controls. Long explanations have a grounded excerpt and an accessible full-text
disclosure. A uniquely matched selected source quote is promoted; the unchanged
complete inspected passage, including any XML, remains available. No markup is run.

## Findings without a correction

A recorded concern does not necessarily have an applicable correction. When a LaTeX
finding has no nonempty prepared source edit, or a PDF recommendation repeats the
original wording exactly, the component shows **No correction available** with the
recorded blocked reason. It does not render identical Original/Suggested columns.
Saved decisions, including Unresolved, remain unchanged; displaying this state
does not write a decision. A legacy acceptance flag cannot enable a no-op action.

Actual source edits retain exact before/after text. If only a bibliography or other
source file changes while the manuscript sentence stays the same, the component
shows that changed file directly. PDF suggestions are labelled **Text recommendation**;
the original PDF remains unchanged. Omitting a PDF replacement retains the existing
citation recommendation behavior, while explicitly returning the same wording is
blocked instead of being converted into an invented replacement.

The service rejects explicitly unchanged replacements and empty source-change
proposals, and acceptance also checks the actual stored source changes or nonempty
PDF recommendation. It does not rewrite old saved decisions or infer semantic
equivalence between different text. Tests and the six-case portable preview use
synthetic examples only: a saved ambiguous Unresolved finding, a legacy true
acceptance flag with no edit, and a source-only change are available alongside the
ordinary example findings. Controlled checks do not establish native acceptance.

Known snapshot/replay codes have readable identity/access qualifications. Raw codes,
file checksums and extraction inventory move into **Source and extraction details**.
Unfamiliar prose qualifications stay visible. This is presentation of recorded data,
not an additional semantic assessment. A model's supported/insufficient verdict does
not alter the server's acceptance eligibility.

## Source-link contract

`rai-review-panel@1` evidence gains optional
`sourceLink: { url: string; label: string }`. The service reconstructs it on every
owned panel read, including old saved reviews, from that evidence's exact receipt
and the saved, validated `publication.pdfUrl` / `publication.physicalPage`. The only
new link is that same PDF URL with its physical-page fragment. The field does not
change saved source state, proposal authorization or export content.

Web passages keep their existing recorded locator URL. The presentation allows only
HTTPS targets on the current public evidence providers: Crossref's work endpoint,
DOI work paths, arXiv abstract/PDF paths, and PMLR publication/PDF paths. Credentials,
ports, query strings, unrecognized hosts and non-page fragments are not linked.
This intentionally omits other providers until their stored targets are reviewed.
No link is inferred from a limitation, title, DOI/arXiv text, uploaded PDF filename
or another manifestation of a paper. Uploaded PDFs without a public-source receipt
have a filename/page locator and no fabricated link.

Links remain real keyboard-accessible anchors with an exact href, no referrer and
an external-navigation label. When available, normal host external-link delivery
handles activation. Failure shows static recovery copy; raw provider errors and
private ticket/file URLs are never passed to the link handler. Source-link failure
does not change any decision or start a download.

ChatGPT external navigation explicitly sets `redirectUrl: false` to preserve the
validated source URL, including its `#page=N` fragment, without appending a
conversation-return query. Other MCP hosts retain their standard `openLink` path.
A refusal or failure does not trigger an automatic second navigation.

New renders use `ui://rai/citation-review-v4.html`. Exact v3/v2/v1 resource aliases
remain anonymously readable as static document-free UI. A host retaining an old
strict client bundle may need a newly rendered/reopened card to understand the
optional evidence field; resource alias availability alone cannot evict a host cache.

## Accessibility and host fit

Host light/dark tokens and live theme changes remain authoritative. Native labelled
controls, visible focus, disclosures, keyboard navigation and reduced motion remain.
Interactive controls have a 44px minimum target. Source text wraps without a nested
scroll area. Expanded view leaves a 184px bottom reserve plus the current host safe
area for the overlaid composer; actions are in document flow. This is a conservative
layout allowance, not a measurement of every native composer's height.

Responsive comparison grids and header wrapping follow the panel's named inline-size
container, so a 390px embedded card stacks even in a wide browser. Browsers without
container queries retain the same rules as viewport-media fallbacks. Wide panels
retain the two-column comparison. See [MDN's container-query guide](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries).

The design follows the native/neutral hierarchy in [OpenAI's UI guidance](https://developers.openai.com/plugins/concepts/ui-guidelines),
live context handling in [OpenAI's official examples](https://github.com/openai/openai-apps-sdk-examples/blob/main/src/get-host-context/App.tsx),
the deliberate reading hierarchy in [Anthropic's frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md),
and semantic controls, focus and overlay guidance in [Vercel's web guidelines](https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/references/command.md).
These were read as design references; no external skill code was installed or run.
The user's preference for a ChatGPT-like surface takes precedence over a separate
visual identity. No dependency was added.

## Controlled preview and checks

After the normal pinned dependency install, run:

```powershell
node scripts/preview-chatgpt-review.mjs
```

Open `.tools/native-review-design-preview/index.html`, or serve that generated
directory through a local static server if the browser requires HTTP. Four standalone
light/dark, 390px/1120px previews run the actual component with explicit synthetic
fixtures and local simulated decisions. The switch-theme and simulated-composer
controls are preview scaffolding only. No account, OAuth token, backend, model,
network retrieval or download is required. The fixed Guo et al. excerpt was checked
against physical page 6 of the original PMLR PDF; its 64-zero checksum is explicitly
synthetic preview data, not a provenance receipt.

Focused tests cover issue labels; concise/full explanations; unchanged exact passages;
separate model rationale; meaningful limits versus disclosed technical details; exact
public navigation and private/active URL refusal; link-failure recovery; host theme and
safe-area changes; unchanged persistence/stale controls; source-link reconstruction;
and exact static-resource aliases over SDK/HTTP discovery. These are controlled
engineering checks. Real native ChatGPT link activation, host-cache refresh, narrow
layout, composer clearance and the ordinary-file decision/export journey still need
root's independent native checks. No researcher/human acceptance is claimed.

Full-paper continuation uses adaptive batches targeting five sweep steps, capped at 20 units and the existing 24,000 passage-byte limit. The 99-short-paragraph control requires seven assessment batches rather than twenty because the existing byte bound still applies. The public work entry point retains a five-unit cap so a cached older record schema can still save every issued unit. With includeNextBatch:true, each record response returns the next bounded batch and current version, removing the intervening work calls. Returning a batch never marks it assessed; every unit still requires an explicit saved assessment. Replaying a saved packet is idempotent, and clients omitting the optional field retain the work/record flow. Existing saved findings/decisions remain in the same review. The assistant is instructed to finish the manuscript sweep before detailed evidence verification; coverage and source verification remain separate. These are throughput and continuation safeguards, not proof that the ChatGPT host will never interrupt a turn. A complete real-paper native rehearsal remains required before a demonstration is certified.
