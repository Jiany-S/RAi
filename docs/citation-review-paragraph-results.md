# Paragraph workflow development regression

The simpler interface completed the exposed emcee case without tool failures. Both conditions
caught both known targets and preserved both controls. **No citation-accuracy advantage was
established.** RAi used fewer source requests but still more total tool calls than the ordinary
reviewer. This is a one-family development regression, not fresh validation or native ChatGPT.

| Condition                               | Delivered units | Targets caught | Control false alarms | Model action responses | Tool calls | Actual source calls |
| --------------------------------------- | --------------- | -------------- | -------------------- | ---------------------- | ---------- | ------------------- |
| Competent ordinary file/search reviewer | 8/8             | 2/2            | 0/2                  | 4                      | 10         | 10                  |
| Paragraph RAi workflow                  | 8/8             | 2/2            | 0/2                  | 6                      | 16         | 8                   |

RAi's 16 calls comprised eight inspections and eight paragraph submissions; the backend recorded
19 assertion assessments without asking the model to create inventory/inquiry/part handles.
The ordinary reviewer reported 17 assertions. This granularity difference is not a recall metric.
The [SDK engineering replay](citation-review-paragraph-workflow.md) separately preserves identical
scripted decisions with 8 to 4 tool calls and 2 to 1 actual reads. It is not model-quality evidence.
The [machine summary](evidence/paragraph-citation-regression-v6.json) keeps these denominators separate.

## What was tested

Implementation: `f55b7ee0e32e595465d7dfffd7cc4232e5ebd7c6`, Node 24.22.3, pnpm 10.32.1.
Both conditions used the same previously exposed emcee manuscript representation and prepared
source pool from the [earlier pilot](citation-review-fresh-results.md). No original manuscript
lookup, new source acquisition or hidden gold was available to reviewers. This does not test the
performance of PDF ingestion, broad natural-gap detection or live scholarly acquisition.

The requested model was `gpt-6.1-sol`, reasoning high, via separate fresh Codex subagents using the
explicit file proxy. Exact served revision, tokens and underlying dollar costs were unavailable.
Both got the same substantive review prompt, appropriate tool mechanics, literal batching and
limits: 50 action responses, 60 tool attempts, 20 underlying source calls, 1 MB serialized context,
196 KB tool-result limit, 10,000 requested output tokens and 30 minutes. Actual SDK catalog,
instructions, code, inputs and runtime were frozen before either first action. One reviewer
operated each condition. This is not repeated sampling or an OpenRouter/ChatGPT product benchmark.

All eight issued units were represented in each final report. All **36/36 native assertion spans**
and **21/21 quoted evidence spans** matched retained text. Every one of the ten first-response
captures matched its published envelope, action text and hash. Both runs ended `finished`, with
zero tool errors. These checks establish provenance and delivery, not semantic completeness.
No paid API/AWS inference was used. There were ten responses with unknown underlying costs;
known-cost subtotal zero does not mean total project spending or inference cost was zero.
Proxy elapsed times (338 and 365 seconds) include operator/file/scheduling overhead and are not
native API latency, researcher time or billed-token comparisons.

## Qualitative findings

**December 1 delivered-evidence correction.** The historical judge could inspect the prepared
source pool. A later audit of both final model dispatches found that neither reviewer was
actually given the Goodman–Weare Table 2 comparison discussed below. Their returned windows
ended at source offset 23,366; that comparison is at offsets 24,689–25,233. Initial packet source
entries contain metadata and hashes, not that missing text. This identifies a missed targeted
source read, rather than evidence that the models ignored an already delivered witness. The
original outputs, scores and judge remain unchanged. See the
[delivery audit](evidence/paragraph-v6-delivery-correction.json).

A separate condition-masked model judge inspected both final reviews, retained source text and
the earlier provisional labels. It judged the core results equivalent:

- Both recovered attribution to the original emcee paper without demanding repeated citations
  for every continuing sentence.
- Both rejected the universal dynesty efficiency guarantee and proposed a bounded comparison.
  Repairs should explicitly retain the source's effective-sample-size-per-likelihood-call metric;
  the evidence does not establish wall-clock speed or a result across all models/settings.
- Both preserved author-owned implementation descriptions and existing Goodman-Weare credit.
- Both requested extra evidence for a generic statement that other ensemble proposals can perform
  better in some applications. The prepared Goodman-Weare source's Table 2 gives a relevant example: walk moves
  have lower autocorrelation time than stretch moves on that test. This supports the generic
  possibility, not superiority of every listed alternative. RAi also labeled its credit unclear
  too readily. The historical judge described an additional calibration weakness outside the
  two predeclared controls; the later delivery audit locates the missing witness outside both
  actual model contexts.

That source comparison supports the literal generic reading. Intended differential-evolution or
kombine-specific superiority remains unverified, so a carefully scoped author-intent question
can still be appropriate; the model adjudication is not a universal necessity label.

The last point suggests a small, testable review rule: match the evidence obligation to the
claim's actual quantifier and scope. A relevant example can support a generic possibility; do not
silently demand an application-specific guarantee or a new benchmark. Inspect likely existing
comparisons before burdening the author with another citation. This is a development hypothesis,
not a validated prompt improvement. Both reviews otherwise kept unavailable-source and
author-intent questions explicit; no clearly harmful imposed edit was identified by the model
judge. Model judging is provisional and does not replace #112 researcher annotation/acceptance.

## Acquisition remains the next separate gate

A bounded public-metadata feasibility probe on Altair/Vega-Lite used the existing live evidence
port. Raw Crossref/arXiv discovery used two HTTP requests; RAi preparation used ten, exhausting
that fixture's cap before verifying its fifth candidate. All responses were successful; this
was local budgeting/selection behavior, not a provider outage. The useful candidate's abstract
had already appeared in discovery. This is not a model comparison or a full-text result, and
the query is now exposed development material. Do not tune on it and call the retry fresh.

A fresh acquisition experiment must preserve native context, give the ordinary reviewer the same
underlying index access and budget, and count internal discovery/verification HTTP requests as
well as model/tool actions. Test relevance selection before eager verification, without relaxing
identity/provenance or changing the paragraph review's selected-source grant. Freeze newly
acquired snapshots before starting semantic review. Researcher-confirmed natural gaps and actual
review time remain unmeasured; the result here does not close #112/#145 or justify superiority.
The subsequent [fresh Gala metadata pilot](citation-review-acquisition-results.md) now tests
that next phase and preserves its negative acquisition result separately.

Private artifacts: `.tools/performance-next/v6` contains the frozen driver/protocol, first outputs,
receipts, complete RAi export, audit, masked reviews, adjudication and acquisition preflight.
The public report is not independent clean-checkout inference replication. Earlier attempts and
negative studies remain unchanged.
