# Collaborator Scout core

Derived fit evidence is a bounded summary of the complete assessment. Terminal returns
synchronously settle abandoned HTTP/model reservations as unknown usage before taking
the immutable usage snapshot; late transport completions cannot release those reservations.

Scout investigates public researcher records for an already authorized Project Profile.
The transport-independent core offers a deterministic comparator (`scout-deterministic@1`)
and an adaptive strategy (`scout-adaptive@1`). The caller supplies the owned project,
frozen UTC `asOf`, observation timestamp, cancellation signal and budget ledger. Authorization,
project-version checks and durable lifecycle records are supplied by the installed
[Scout platform](scout-platform.md). Direct core callers still supply their own recorder;
the installed binding awaits the owned PostgreSQL lifecycle store.

## Actions and evidence

The adaptive loop observes bounded run state, requests one strictly validated action, checks
its references and limits, dispatches one tool, records a concise step, and repeats. The six
actions are `search_authors`, `inspect_author`, `inspect_works`, `finish`, `abstain`, and
`escalate`. Search arguments contain keyword/method indexes; core builds the public query
with the researcher provider's branded builder. No model-authored query, URL fetcher,
outreach sender, approval issuer or scheduler is available.

Canonical `https://openalex.org/A...` author IDs pass unchanged through the researcher adapter.
One run-scoped `ResearcherBudget` shares the ledger's request gate for every page and retry.
The adapter preserves provider evidence IDs, strict result DTOs, source years, untrusted
expertise signals, identity updates, retrieval warnings and per-call attempt/usage metadata.
Returned provider evidence is ingested before any identity, affiliation or expertise reference
is accepted. Missing or malformed references fail with `OUTPUT_INVALID`.

An ORCID and matching canonical author ID must agree in fetched authorship before identity
can become supported. Distinct same-name coauthors remain separate; provider ambiguity or
conflict survives subsequent searches, profile fetches and works calls. Names and citation
counts cannot verify identity. Source-reported authorship is evidence, not independent
verification. Fit compares inspected work text with topic terms and separately wanted
capability terms; it does not use citation counts. Final recommendations must pass these
deterministic checks, user exclusions and source-evidence checks even when a model asks to
finish. Finish citations must concern the recommended author and include fetched work or
derived-fit support. Repeated works calls retain previously inspected distinct IDs/DOIs.

Affiliation `observedOn` means retrieval date. Recency uses source dates or source years.
A year is an interval: only a whole source year inside the frozen window proves recency;
boundary years and missing source dates stay unknown. Historical-only evidence cannot
become current by fetching it again. Missing contact history stays `unknown`; explicit
`excluded_by_user` wins over `contacted`, and contacted recommendations retain a warning.

## Limits, stopping and failures

| Ceiling                                                         | Value                                                 |
| --------------------------------------------------------------- | ----------------------------------------------------- |
| Discovered authors / inspected candidates / works per candidate | 10 / 3 / 5                                            |
| Default and maximum recommendations                             | 3                                                     |
| HTTP attempts / model invocations / combined attempts           | 10 / 8 / 18                                           |
| Input plus output tokens / estimated spend                      | 8,000 / USD 0.10                                      |
| Each HTTP request / model invocation                            | 5 s / 15 s, clipped to remaining run time             |
| Works window                                                    | Five years ending on frozen `asOf`; at most ten years |
| Invalid outputs / consecutive steps with no new evidence        | 2 / 2 by default                                      |
| Canonical observation JSON / model output tokens                | 8,192 characters / 200 tokens by default              |

Callers may tighten the ledger's ceilings. Reservations precede dispatch and settlements
preserve conservative reservations when usage is unknown. Nonfinite, fractional, negative
or unsafe token components and malformed prices are refused. Observed usage overruns remain
accounted, including reports with only one token count, and cause a terminal budget failure
before another tool or successful finish. Partial usage retains at least each component's
reservation and increases it for any observed overrun.
Per-call provider metadata distinguishes logical offline attempts from real network requests.
Model retries each consume an invocation; SDK retries are disabled. At most two explicit
adapter retries occur, with abortable bounded backoff. A provider method may legitimately
perform several individually bounded HTTP requests and run longer than five seconds within
the fixed run deadline. The core races noncooperative tools/model delegates against that
deadline and cancellation; it does not restart the deadline at each step.

Safe stops include sufficient supported recommendations, repeated no-new-evidence steps,
identity ambiguity/conflict, explicit abstention/escalation, invalid-output limit, cancellation,
deadline and exhausted budgets. Returned states are `completed`, `partial`, `abstained`, and
`escalated`; terminal failures include `failed`, `cancelled`, `timed_out`, `budget_exhausted`
and the owning platform's `stale_project` boundary. Budget exhaustion is
`BUDGET_EXHAUSTED`, never partial success. Every failure returns no recommendations.
Search and candidate partial retrieval remains visible even after later successful calls.
Recoverable search failures also mark surviving recommendations as partial and retain a
`PARTIAL_RETRIEVAL` warning.

## Prompt, model configuration and pricing

The prompt is `scout-prompt@2`, SHA-256 hashed from the exact system template. The model
adapter is `bedrock-scout@2`; it has its own parser and requires `BEDROCK_SCOUT_MODEL_ID`.
It never inherits the drafting model. Credentials use the standard runtime credential chain.
No raw prompts, outputs or provider exception text are recorded.

Observations exclude project title, private context, emails and prior-contact evidence text.
Owned need terms and fetched text appear as JSON data. Deterministic projection may clip
descriptions and remove history, retaining all action indexes and candidate/work/evidence IDs.
If that projection cannot fit the configured cap, the run fails closed; it never silently
drops required reference IDs. Hashes cover the complete actual model-visible projection.

Paid calls require a selected-model pricing table with explicit
`inputTokenBound: "utf8-bytes-plus-128@1"`. The installed `SCOUT_PRICING_FILE`
uses the reviewed operator `rates[]` manifest with source/date/currency metadata in
[Scout platform](scout-platform.md). The following smaller shape belongs only to the
standalone core test helper `loadScoutPricingFile`, not installed platform configuration:

```json
{
  "schemaVersion": 1,
  "version": "operator-rates@1",
  "model": {
    "modelId": "YOUR_CONFIGURED_MODEL_ID",
    "inputTokenBound": "utf8-bytes-plus-128@1",
    "inputUsdPerMillionTokens": 1,
    "outputUsdPerMillionTokens": 1
  }
}
```

The shown rates are illustrative, not current prices. The operator must verify and pin
applicable prices and model compatibility. The bound reserves one input token per UTF-8
byte of exact system/user text plus 128 tokens of message framing. It assumes a text-only
tokenizer with byte fallback and framing within that allowance; an operator must attest
that the selected model satisfies it. An unverified model/bound or missing applicable rate
must not dispatch a paid request. Fake-client tests establish accounting and failure behavior;
they do not establish actual tokenizer compatibility, real billing or model quality.

## Development replays and checks

JSONL replay schema version 1 stores case ID, zero-based step, exact observation SHA-256,
strategy/model/prompt versions, a strict action and explicitly synthetic usage. Both file
parsing and direct construction validate the whole record set: unknown fields, malformed
actions, duplicate keys or steps, missing steps and version mismatches reject it. Only an
explicit development-case allowlist is accepted. A key can be consumed once in sequence;
a changed observation fails with `OUTPUT_INVALID`, with no closest-match or live fallback.
Nominal terminal outcomes also require all records consumed. Cancellation, timeout and
budget/model/tool failures preserve their primary failure rather than replacing it with an
unused-trailing-record diagnostic. Replay model usage is `offline_replay`/`synthetic`, with
zero model network requests, and consumes the same logical invocation/token budgets.

Fresh development scenarios cover real offline-provider integration through both strategies,
different next actions, fit/complementarity, identity uncertainty, old/unknown source years,
large bylines, contact restrictions, malformed actions/evidence, injection, retries, budget
edges, recorder failures and noncooperative cancellation/deadlines. These are engineering
checks with author-written fixtures; they do not measure research usefulness or real-model
success. No final holdout data is loaded into these fixtures or ordinary CI.

Using the repository's required Node and package-manager versions:

```powershell
pnpm exec vitest run --project unit --project security scout
pnpm typecheck
pnpm lint
node node_modules/prettier/bin/prettier.cjs --check --end-of-line auto .
```

An optional paid one-decision smoke must be explicitly run by an operator after configuring
the separate model ID, region, credential chain and a verified pricing file. The following
uses only a small synthetic observation and does not install Scout in REST/MCP:

```powershell
@'
import { createBedrockScoutModelFromEnv } from './src/workflows/collaborator-scout/model.ts';
import { loadOperatorPricing } from './src/scout/pricing.ts';
import { createBudgetLedger } from './src/workflows/collaborator-scout/budget.ts';
const id=process.env.BEDROCK_SCOUT_MODEL_ID;
const file=process.env.SCOUT_PRICING_FILE;
if(!id || !file) throw new Error('Configure separate Scout model and verified pricing file');
const now=Date.now;
const ledger=createBudgetLedger({now,deadlineAtMs:now()+60000,rates:loadOperatorPricing(file,id)});
const observation={schemaVersion:1,step:0,need:{keywords:[{i:0,t:'cell segmentation'}],methods:[],aims:['uncertainty']},window:{start:'2021-10-21',end:'2026-10-21'},budget:{httpLeft:10,modelLeft:8,tokensLeft:8000,inspectedLeft:3},authors:[],inspected:[],evidence:[],history:[]};
const result=await createBedrockScoutModelFromEnv().decide({signal:AbortSignal.timeout(60000)},observation,ledger);
console.log(JSON.stringify({action:result.action.action,usage:result.usage}));
'@ | node --import tsx --input-type module -
```

Keep actual smoke results separate from replay/fixture outcomes. Missing paid access leaves
real-model comparison unmeasured. The standalone in-memory recorder is a test helper.
The installed binding uses the durable owner/version-checked store; see the compiled
synthetic development replay chain in [Scout platform](scout-platform.md). That chain
does not establish real-model or research-quality outcomes.
