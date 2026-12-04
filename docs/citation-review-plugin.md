# Host-driven citation review foundation

Issue: [#141](https://github.com/Jiany-S/RAi/issues/141). This is an isolated
stdio MCP adapter and a loopback operator panel. The legacy citation-audit
factory, platform composition, database and migrations remain separate.

## Run locally

`pnpm demo:review` opens an empty local workspace. Add `--fixture` to open the
offline sample. New drafts appear in **Recents** with a date-and-time title.
Use the sidebar or **Search drafts** to open a draft. A draft’s row menu can
rename, move, or delete it. Draft titles and folders are browser-tab preferences.
File changes create a new review revision. The panel protects the root from
deletion and blocks changes to referenced includes and bibliographies.
Deletion also drops its findings and decisions and leaves source files on disk
untouched. The panel checks the selected revision and generation before deletion.

Use the repository's pinned Node 24 and pnpm 10. Install the frozen lockfile in
the checkout, then run either command (scripts are added by the integration PR):

```powershell
pnpm review:mcp
pnpm review:ui --fixture
```

Direct equivalents, including before package-script integration:

```powershell
pnpm exec tsx src/mcp/citation-review-main.ts
pnpm exec tsx src/review-ui/main.ts --fixture --panel-port=4191
```

The stdio entrypoint also starts a panel over the same in-memory session store.
Its loopback URL is printed to **stderr**; stdout contains only MCP messages.
Launch the stdio entrypoint through your MCP client and use that process’s
loopback URL. Add the draft in the panel, choose **Review with MCP**, and paste
the copied request into that same client. The request identifies the uploaded
revision without including draft text or operator credentials. It uses a local
evidence search for a supplied snapshot and the discovery and verification
steps for the opt-in public index. After the
client records its assessments, choose **Refresh assessment** and inspect the
findings in the panel. A standalone `demo:review` process has its own session
store and shows the manual workflow.

For example, from the checkout in Git Bash, launch a local Codex client with
the RAi tools configured for this invocation:

```bash
mise exec -- codex \
  -c 'mcp_servers.rai.command="node"' \
  -c 'mcp_servers.rai.args=["node_modules/tsx/dist/cli.mjs","src/mcp/citation-review-main.ts","--live","--citation-command=cite","--panel-port=4191"]'
```

If Git Bash cannot find `codex` on `PATH`, replace `codex` after `mise exec --`
with the quoted absolute path to the installed `codex.exe`. For the desktop
installation, look under `%LOCALAPPDATA%/OpenAI/Codex/bin`.

Once the client starts, open <http://127.0.0.1:4191>. The `--live` options in
this example supply public-index lookup and a generic `\cite` template.
Suggestions depend on what the client finds and what evidence it can inspect.

### One shared server for several MCP clients

Clients such as the Codex desktop app start a new stdio process for each chat or
status check. Each process holds its own in-memory drafts and competes for the panel
port, so a second process fails at startup. Instead, start one long-running server:

```powershell
pnpm review:serve            # add --live for Crossref/arXiv evidence
```

It serves the panel at <http://127.0.0.1:4191> and the same eight tools at
`http://127.0.0.1:4191/mcp`, backed by one session store. Every client sees the
drafts added in the panel. The endpoint binds to loopback only, rejects other `Host`
values and any request carrying a browser `Origin`, and requires a bearer token. The
token is `RAI_REVIEW_MCP_TOKEN` when set, otherwise the per-user file
`~/.rai/review-mcp-token`, created on first start and never stored in the repository.
Point the client at it, for example in `~/.codex/config.toml`:

```toml
[mcp_servers.rai]
url = "http://127.0.0.1:4191/mcp"
http_headers = { Authorization = "Bearer <contents of ~/.rai/review-mcp-token>" }
```

The transport is stateless: each request gets a fresh MCP server over the shared
review sessions and optional cited-source sessions, with no server-initiated stream.
Source selections and inspected bindings survive separate HTTP requests within the
same runtime. They remain scoped to their review ID and draft generation; another
review or a changed draft cannot reuse a selection. Stop the server with Ctrl+C;
drafts are not persisted.

With `--live`, the shared server allows 250 Crossref/arXiv requests per process
(the stdio default is 100). The budget is shared by every client and reset only by a
restart. A finding typically costs three to four requests: one search queries both
indexes, then one lead is verified.

`--fixture` (alias `--demo`) loads a prepared sample draft based on a public
paper, with seeded findings and citation previews. It makes no network or model
calls. The panel-only entrypoint leaves stdout unused. Assets are embedded
TypeScript strings, so compiled `dist` entrypoints need no separate static-asset
copy.

`pnpm review:ui --uncited-fixture` is available in this checkout and starts the same
offline walkthrough with no in-text citation and an empty selected `refs.bib`. Inspect the
proposed citation and new bibliography entry, accept it through the operator panel, and download
the reviewed proposal. The exported `proposedSources` map contains the complete proposed `.tex`
and `.bib` contents; unaccepted proposals stay out of that map. The source remains a synthetic
fixture, with no inference, network access or researcher acceptance measurement. The flag cannot
be combined with live discovery or a source snapshot. For a real uncited project, supply an
explicitly referenced empty bibliography and a confirmed format with the selected source corpus;
RAi does not invent a bibliography file or silently choose a venue style.
The [uncited-draft branch report](citation-builder-branch.md) records its verified export
mechanics and the failed fresh quality comparison; it is not a default-quality endorsement.

Open the printed `http://127.0.0.1:<port>` URL. Select the fixture session to
inspect claim context, source identity, inspected passage and proposed changes.
Accept or reject a source suggestion, then download the JSON report and proposed
source. The original source is included separately and is never written to disk.
After accepting a group, choose **Use reviewed proposal as next draft** to
apply that group atomically in memory. This creates a new revision, preserves
the prior decision history, invalidates coverage/evidence/previews and offers
the next paragraph batch with the new citation keys for another review.

For another paper, upload up to 40 `.tex`/`.bib` text files (one megabyte combined)
or paste LaTeX; choose the root file explicitly. Source names are virtual paths,
never filesystem reads. Nested projects can be supplied using the MCP `sources`
map; browser file selection uses file names and rejects collisions. PDFs, TeX
execution and automatic full-text retrieval are outside this adapter. Amir's
[#131 PDF reference reader](https://github.com/Jiany-S/RAi/pull/131) and
[#132 accepted-verdict patch builder](https://github.com/Jiany-S/RAi/pull/132)
are independent work; this foundation does not duplicate or claim those paths.

The default process has no evidence index/template. It can assess draft coverage
and produce a report, but evidence/preview operations return explicit unavailable
codes. A deployment injects `deterministicEvidencePort(dependencies)` and a
confirmed `ConfirmedTemplate` into `ReviewSessions`; it must authorize any index
calls. The synthetic fixture exercises that same preparation, quote-validation
and citation-formatting path with an offline resolver.

The integration also provides an explicit public-index development mode:

```powershell
pnpm review:mcp --live --citation-command=cite
# Panel without stdio; the developer supplies host assessments manually:
pnpm review:ui --live --citation-command=cite
```

`--live` enables existing Crossref/arXiv metadata/abstract resolvers, explicit bounded discovery,
and a process-local cache (64 records, 128 KB per record). At most 100 HTTP dispatches occur in
that process, including retries; restart is an operator action, not an automatic budget reset.
Source preparation reports cumulative `sourceUsage`. It does not retrieve full-text PDFs, inspect
tables/images, call models, or guarantee comprehensive search. Outages/absent abstracts remain
explicit evidence limitations. The opt-in is incompatible with `--fixture`.

The `--live` MCP catalog advertises the selective discovery inputs for `rai_review_inspect_evidence`.
Use `{searchTerms, discoveryOnly: true}` to inspect unverified leads when discovery is authorized,
then `{candidateId}` to verify a selected lead for the current claim. The default catalog retains
the eight-tool evaluator's pinned description.

`--citation-command=cite|citep|parencite|autocite` explicitly selects the existing LaTeX command,
before-period placement, and a generic operator template requiring author/year. It preserves the
project's bibliography style; it does not certify APA/IEEE/ACM compliance or fill missing metadata.
The report returns its exact template ID. The first venue-specific formatting evaluation remains
a separate frozen choice with the selected papers.

The packaged skill at `plugins/rai-citation-review` has a portable manifest and no fabricated
remote server mapping. Its tools must be connected separately; the package alone does not install
a hosted ChatGPT service or grant access to files. Configure a local stdio client with Node 24,
the absolute compiled entrypoint, and explicit arguments. Do not distribute runtime `.env`, caches,
private drafts, node_modules, or credentials as a plugin archive.

## Tool contract

Every result has `{status:"ok", result:...}` or a static sanitized error code.
Every mutation, batch request and export after opening requires both `sessionId` and the current
`revision`. The read-only report alone permits omitting `revision` to refresh
the handle after an intentional operator edit; explicitly stale revisions are
still rejected. Tool inputs are strict; a boolean such as `humanApproved` cannot
authorize any change.

| Tool                                    | Purpose                                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------------------------ |
| `rai_review_open`                       | Open `{draft:{sources,root?}}` as a new bounded session.                                   |
| `rai_review_next_batch`                 | Issue the next paragraphs, IDs and context; retries return the outstanding batch.          |
| `rai_review_record_assessment`          | Record exact issued paragraph coverage and host-attributed gap proposals.                  |
| `rai_review_report`                     | Read coverage, findings, limitations, evidence, previews and separate operator decisions.  |
| `rai_review_inspect_evidence`           | Prepare source evidence for a current claim, using configured deterministic adapters.      |
| `rai_review_record_evidence_assessment` | Validate host support labels and exact quotes against session-held evidence.               |
| `rai_review_preview_citation`           | Create an inert citation preview bound to claim, evidence, template and revision.          |
| `rai_review_export`                     | Export the report, original sources and source proposals already accepted by the operator. |

Assess every paragraph in the returned batch explicitly. `findings: []` is a
valid paragraph assessment; omitted paragraph IDs are not assessed. Pass the
core assessment as `assessment`:

```json
{
  "batchId": "<issued batch ID>",
  "revision": "<current revision>",
  "attribution": { "host": "ChatGPT", "model": "<host-reported model>" },
  "paragraphs": [{ "paragraphId": "<issued paragraph ID>", "findings": [] }]
}
```

For evidence preparation use `{sessionId,revision,claimId,input:{}}`, or explicit
`input:{searchTerms:"..."}` where discovery is configured. Never send private
draft text as search terms implicitly. Metadata resolution uses bibliography
metadata. Configured index adapters may send those fields to their providers.
`openWorldHint` is true on the evidence preparation tool for that reason.

With the public-index adapter, broad searches can use `input:{searchTerms:"...",discoveryOnly:true}`.
This returns up to five provider observations, with an exact bounded abstract when available.
An observation remains unverified and cannot support a citation preview. Refine the query if the
returned leads lack useful material. Then send `input:{candidateId:"<returned id>"}` in the same
claim and review generation to verify one observation. Only the resulting verified evidence ID
is eligible for support assessment and preview. The two modes share the cumulative `sourceUsage`
budget, including upstream retries. Candidate IDs expire on draft changes. The search-terms-only
form retains combined discovery and verification.

A review stores at most 400 evidence records, 16 per claim. Of a claim's 16, at most 10 are
unverified discovery leads, so the rest stays free for verifying selected leads. Leads past a
claim's ten are dropped from the result, which then lists `discovery-lead-limit`. Verified
evidence is stored whole or not at all. When a claim or the review is full, inspection fails with
`EVIDENCE_LIMIT`. A review holds at most 200 citation previews.

For support, pass `{sessionId,revision,claimId,evidenceId,assessment:{attribution,
answer}}`. The answer follows the existing `SupportAnswer` contract:
`label`, `explanation`, `sentenceQuotes`, `abstractQuotes`; each quote has exact
UTF-16 half-open `start`, `end`, and `text`. The `abstractQuotes` field names the
prepared inspected text even for a selected full-text passage. Support labels
remain host-reported semantic proposals; exact quotes validate provenance,
not semantic truth. A title or identity match is insufficient support.

No model adapter or provider completion is imported by this transport/session
path. Prepared evidence comes from the server's store; a model cannot provide a
replacement evidence object. Re-preparing evidence cannot overwrite a reviewed
artifact, and changed artifacts under an existing ID are rejected.

Application tool responses include content-free `_meta['rai/trace']` with an operation ID, static
tool/outcome/code, and duration. The entrypoint emits those allowlisted events to stderr; stdout
remains MCP protocol. Optional observer delivery is best effort and cannot change the operation's
state/result. No source text, input arguments, IDs identifying drafts, quotes, URLs, or keys enter
these traces. SDK schema/JSON-RPC rejections before the handler are outside this application trace.

## Operator trust boundary

Accept/reject and intentional draft editing are available only through the
separate local HTTP panel. There are no MCP tools for those actions. Accept
requires a stored preview matching the exact claim, evidence and revision;
operator edits/decisions also require the current random draft-generation ID,
so an A-to-B-to-A draft revert cannot reactivate an old HTTP action. Preview IDs
include that generation, and the core human finding confirmation binds the
current assessment batch. Conflicting edits are refused atomically. A source rejection leaves the citation
gap unresolved. Export applies accepted preview edits only to a returned copy.
It is a proposal, not a committed manuscript or a file patch application.
The separate operator apply action uses the same conflict-checked group as a
new in-memory draft and resets coverage; acceptance alone does not change the
reviewed revision.

The panel binds only `127.0.0.1`, checks the exact Host and Origin, requires an
HttpOnly SameSite=Strict operator cookie plus a CSRF header, disables framing,
uses a restrictive CSP and renders draft/source values through `textContent`.
Bodies, sessions, artifacts and history have explicit bounds. Request errors
and startup failures contain static codes, never raw drafts/provider errors.
The actor is fixed by the local adapter; supplied actor names are not trusted.

This is a **local operator boundary**, not proof of physical human presence or
protection from other processes on the same machine. Sessions expire after one
hour without access, are capped at eight, and disappear on process exit. A new
draft revision invalidates coverage/evidence/previews and moves prior findings
and operator decisions to bounded stale history. Old decisions cannot authorize
new edits. Rejections are retained as stale history, not silently reapplied to
changed evidence.

## Live ChatGPT integration remains gated

This code does not expose a public or remote MCP HTTP route, register a ChatGPT
plugin, serve a ChatGPT iframe, implement OAuth, or process ChatGPT file IDs.
Do not tunnel this anonymous local panel to the internet for private drafts.

The current official plugin docs recommend useful MCP tools first and optional
UI after that; new hosted UI uses the MCP Apps bridge and
`_meta.ui.resourceUri`. File inputs need host-authorized file references rather
than arbitrary supplied URLs. Private user data and write actions require
authenticated access. See the official [server guide](https://developers.openai.com/plugins/build/mcp-server),
[UI guide](https://developers.openai.com/plugins/build/chatgpt-ui),
[file extension reference](https://developers.openai.com/plugins/reference), and
[authentication guide](https://developers.openai.com/plugins/build/auth).

Before claiming a live private-draft plugin, test authenticated identity/session
isolation, OAuth discovery/PKCE/token validation, authorized file ingestion,
revocation/deletion, the actual hosted MCP Apps bridge, and an independently
authenticated operator action channel. Tool/UI visibility metadata alone is not
human authentication. Coverage and finding resolution must remain distinct.

## Failure matrix and verification

| Failure                                               | Result                                                             |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| Invalid/oversized/unsafe-path upload                  | Rejected before opening a session.                                 |
| Missing paragraph assessment or forged approval field | Core rejects atomically; coverage does not advance.                |
| Missing/stale/foreign claim, evidence or preview      | Static error; no operator decision or source mutation.             |
| Repeated preparation/reassessment after preview       | Existing evidence stays immutable; conflicting artifact refused.   |
| Cross-origin, bad Host, missing cookie or CSRF        | HTTP 403/421 before operator actions.                              |
| Source suggestion rejected                            | Gap stays unresolved; export leaves that proposal unapplied.       |
| Intentional draft edit                                | New revision; old coverage and previews cannot authorize a change. |
| Conflicting accepted insertions                       | `EDIT_CONFLICT`; choose/edit the combined source intentionally.    |

The scoped tests use the official MCP client over in-memory and actual stdio
transports, real loopback HTTP requests, a runnable browser script with DOM
interaction, and the deterministic synthetic evidence/formatting path. They
exercise download output, stale revisions, strict input, unsafe upload names,
operator-cookie/Origin/CSRF/Host checks, inert hostile document rendering,
source rejection and evidence immutability. No paid inference is needed.

```powershell
pnpm typecheck
pnpm exec vitest run --project unit tests/unit/citation-review-ui.test.ts --project e2e tests/e2e/citation-review-mcp.test.ts tests/e2e/citation-review-http.test.ts --project security tests/security/citation-review-panel.test.ts
pnpm exec eslint src/mcp/citation-review-main.ts src/mcp/tools/citation-review.ts src/review-ui tests/unit/citation-review-ui.test.ts tests/e2e/citation-review-mcp.test.ts tests/e2e/citation-review-http.test.ts tests/security/citation-review-panel.test.ts
```
