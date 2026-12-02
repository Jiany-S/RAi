# RAi accounts, projects and ChatGPT: implementation plan

This preserves the architecture and November 28 implementation breakdown. Current execution,
ownership and consolidated acceptance are [the delivery plan](delivery-plan.md) and #141/#150;
the original smaller issues are historical context rather than parallel active work.

Status: implementation started November 28, 2026. Owner: **Jiany-S**, roadmap [#143](https://github.com/Jiany-S/RAi/issues/143).
Presentation: December 5. The current foundation at `55ef93a` / #142 is local stdio/loopback.
Hosted accounts, selected-file project creation, PDF intake and connected sources below are
separate work, not capabilities established by the foundation's tests. See the
[implemented intake slice and remaining host gates](citation-project-intake.md). Check live PR state before work.

## Product contract

One RAi account serves the thin web project hub and ChatGPT. A researcher can select connected
projects in the hub, or select a PDF in ChatGPT and ask RAi to review it. Both use the same owned
project, document versions and review history. No empty-project form, research profile, provider
connection or model API key is required merely to review an uploaded PDF.

ChatGPT reasons; RAi prepares bounded context/evidence, tracks coverage and previews corrections.
The hub manages projects/connections and shows results. Amir owns evidence/verification (#144);
Jad owns controlled evaluation/results (#145). This plan does not add a second inference backend.

```mermaid
flowchart LR
    A[RAi hub: sign in and select a source] --> C[Same RAi account and owned project]
    B[ChatGPT: connect RAi and select a PDF] --> C
    C --> D[Immutable document snapshot]
    D --> E[Contextual review and evidence verification]
    E --> F[Researcher decisions and guidance or export]
    F --> G[New draft revision and another review]
```

## Entry journeys

**Portal-first:** sign in; optionally connect a provider; select permitted projects/repos. RAi
creates named project entries. Connect RAi in ChatGPT with the same account, then ask “Review my
project X” or a question about its selected documents. Show the selected source/revision.

**ChatGPT-first:** connect RAi; offer RAi signup/sign-in during authorization if needed. Select
an uploaded PDF and request review. RAi creates an owned project or attaches to the explicitly
identified existing project. Return “Created X from draft.pdf; processing.” Show extraction/review
status; the project appears in the portal automatically. Rename/connect sources later if desired.

**Return with changes:** selected uploads or explicit source refresh create immutable revisions.
Keep earlier reports historical. Old batches/evidence/previews/decisions cannot authorize a new
revision. Ask a short question only for real ambiguity: duplicate names, unclear attach/create
intent, multiple roots or an unconfirmed style. Retries should not ask the user to repeat setup.

A requested project create/import is a reversible application write, not acceptance of manuscript
corrections. RAi adds no redundant confirmation for an already requested import. Correct tool
annotations and host/provider consent policies still apply; do not promise zero host prompts.
Explain at onboarding that selected material is saved for project review and offer deletion controls.

## Identity and minimal project state

Reuse the established managed RAi identity approach after reviewing #51/#57/#58. Browser login and
MCP authorization resolve to the same stable internal user. Source-provider accounts are separate
connections. Email/display-name equality does not link accounts. Reconnect/refresh/rename must
not create a new owner. Show the active RAi profile to make account mismatch visible.

Use authenticated HTTPS and current OAuth/profile contracts. The plugin-specific Sign in with
ChatGPT flow is a documented limited partner trial, not the baseline signup dependency. Test the
actual target account/workspace, scopes, refresh/revocation and file/UI capabilities. Documentation
or an Inspector connection alone does not establish hosted acceptance.

| Entity           | Responsibility                                                                                                                           |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| User             | Stable internal owner mapped from validated identity                                                                                     |
| CitationProject  | Owner, title, optional description/profile, state and optimistic version                                                                 |
| Connection       | Owner, provider, selected access, encrypted credential reference and revocation state                                                    |
| ProjectSource    | Deliberately selected upload/repo/Overleaf project and draft/evidence role                                                               |
| DocumentSnapshot | Immutable content/extraction hashes, private asset reference, source revision, extractor version/config, blocks/locators and limitations |
| ImportOperation  | Owner/target-bound retry key, bounded job state and safe status/error receipt                                                            |
| ReviewRun        | Owner/project/snapshot binding, review-spec version, separate coverage, findings, decisions and saved report                             |

The old ProjectProfile create DTO requires aims/methods/keywords. Do not invent them or weaken the
old workflow contract. Prefer an additive minimal citation-project model with explicit legacy
links, reusing existing PG transactions/ownership patterns. Allocate migrations after checking
pending stacks; never edit an applied migration.

Persist selected original assets privately when needed for later PDF viewing. Temporary ChatGPT
download URLs are not durable storage. Define retention/deletion before a private pilot. Distinguish
manuscript PDFs from cited-source evidence PDFs; generated BibTeX offsets are not PDF coordinates.

Import states are `received`, `processing`, `ready`, `partial`, `blocked`, `failed`. These describe
extraction/access, not correctness. Ready snapshots can start review. Partial snapshots retain
omitted pages/regions and support explicitly partial review. Failure is not an empty successful paper.

Persist projects, snapshots, import status, decisions and saved reports. An initial single-instance
deployment may mark active reviews interrupted after restart and start a fresh run from its saved
snapshot. Never silently mark it complete or reuse stale approval. Exact mid-batch resumption and
horizontal scaling wait for implemented/tested durable core rehydration. Provider disconnect
blocks new reads/refresh; saved-copy retention/deletion must be explicit. Project deletion blocks
access and prevents pending jobs from publishing artifacts.

## One shared intake and bounded tools

Portal uploads and authorized ChatGPT file references use one import service. Validate actor/file
access, stage/validate bounded bytes, hash content, then transactionally associate project, source,
snapshot and job. Identical retries return the same receipt; conflicting key reuse fails. Detect
duplicate content without silently merging unrelated projects. Version checks prevent late jobs
from replacing a newer selection. Long extraction returns a status receipt rather than holding
an MCP call indefinitely.

The first slice uses explicit project binding and exact server-side SHA-256 only. The project has
one logical draft document with immutable versions. An untargeted exact match reuses its version;
new bytes with existing projects produce one target/new-project choice. The first upload can
create automatically. No filename guessing, similarity index, embeddings or inference service is
needed for this decision. Store bounded assets and job receipts in the existing PostgreSQL
transaction; a bounded local extraction worker uses durable claim leases and status-read retries.

Proposed capabilities; review/version exact names and schemas before implementation:

| Capability                     | Purpose                                                          |
| ------------------------------ | ---------------------------------------------------------------- |
| Authenticated profile          | Stable current account from validated credentials                |
| List/get owned projects        | Bounded metadata, source readiness and review state              |
| Import selected file           | Create a project or attach a snapshot atomically; return receipt |
| Read import status             | Bounded progress/error read for extraction                       |
| Refresh selected source        | Explicit new authorized snapshot, with visible freshness         |
| Retrieve/search project blocks | Bounded source text/locators for questions and review            |
| Open snapshot review           | Resolve an authorized snapshot into the shared review engine     |

Reuse suitable project/read semantics without exposing historical Scout/Inbox tools. Initially,
keep onboarding outside the API evaluator's eight-tool allowlist. Semantic comparisons receive
the same frozen authorized snapshot; account/import operations have a separate acceptance track.

For native file handoff, declare the top-level field in `_meta["openai/fileParams"]`. Declare
`download_url`, `file_id`, `mime_type`, `file_name`, requiring only the first two inside the file
object. Feature-detect optional file-library selection and supply upload fallback. Do not assume
access to every chat attachment. Receive the host-authorized file payload in that declared input;
an arbitrary model-authored URL is not authorization. Do not echo or retain its temporary download
URL in RAi results, prompt bundles, project metadata or traces. Keep binaries, provider credentials
and raw errors out of model payloads/logs; the native file-reference field is the bounded exception.

Begin project questions with deterministic bounded text retrieval; no embedding/inference service
is required merely to retrieve project passages. ChatGPT answers from returned text/locators.
Preserve inspected text for quote validation. External scholarly discovery remains explicit.

## Interface and corrections

The portal needs Projects, optional Connections and account/data controls. Project detail shows
documents/versions, import status, last reviewed revision, limitations and reports. Auto-name
projects; progressively disclose root/style choices. Provider connection is optional for uploads.

The review view shows exact claim/location, reason/type, source identity/version, inspected text
and scope, suggested correction and remaining decision. Keep paragraph triage, existing
claim-citation verification, unique-source identity and unresolved findings separate. PDF mode
exports guidance/report. Editable LaTeX mode can preview supported source changes.

Prove tools/auth/files using readable ChatGPT results and an authenticated review link first.
Then share the view model in supported MCP Apps UI, with a usable fallback on the actual clients.
Do not invent deep-link behavior. UI visibility is not proof of human action: keep researcher
decisions in a separately authenticated, revision-bound operator flow. Import success or accepting
one proposal never means the manuscript is completely verified.

## Connected sources

Source ZIP import belongs to shared intake (#149), independent of provider connections. For #147,
validate one connection route after the uploaded-file journey works. Prefer selected-repository
GitHub read access when available; its adapter is absent from the old provider stack and must be
implemented. Request least-privilege selected access.

Direct Overleaf Git is an alternative needing actual Git access, protected token handling and a
reviewed isolated Git host; the older port is not a production implementation. Overleaf Git/GitHub
sync are premium capabilities. GitHub sync is manually triggered: a GitHub commit is not evidence
of the latest unsynchronized editor state. Display snapshot identity/time and refresh explicitly.
No remote pushes or two-way editor synchronization are part of this slice.

## Dependency order and owners

All five slices belong to **Jiany-S**. Amir/Jad consume agreed contracts and retain their own
evidence/evaluation tracks. Use small dependent PRs within each slice.

| Order | Issue                                                                    | First acceptance                                                             |
| ----- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 1     | [#148](https://github.com/Jiany-S/RAi/issues/148) identity/project shell | Same project/account in portal and actual ChatGPT; foreign user denied       |
| 2     | [#149](https://github.com/Jiany-S/RAi/issues/149) file/ZIP intake        | Selected ChatGPT file creates exactly one project; portal shows import state |
| 3     | [#146](https://github.com/Jiany-S/RAi/issues/146) PDF review-only        | Permitted PDF produces anchored guidance; extraction gaps stay visible       |
| 4     | [#150](https://github.com/Jiany-S/RAi/issues/150) shared UI/integration  | Actual host reaches evidence, researcher decision/export and update/rescan   |
| 5     | [#147](https://github.com/Jiany-S/RAi/issues/147) one connected source   | Authorized project imports a pinned snapshot with honest freshness           |

After identity/snapshot contracts are agreed, extraction and UI can use deterministic fixtures in
parallel. First milestone: **ChatGPT selected upload -> owned project -> portal visibility**.
Next: one permitted paper through real review. Then add another entry route using the same service.

## Reuse and evidence gates

| Existing work                          | Reuse                                                                | Gate                                                                   |
| -------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Current project domain/PG repositories | Ownership, optimistic versions, pagination                           | Heavy profile DTO does not fit upload-created shells                   |
| #51 identity/connections               | Internal users, sessions/CSRF, encrypted connections/epochs          | Review wiring; GitHub adapter is absent                                |
| #56 documents                          | Bounded PDF extraction/page locators, immutable versions/checkpoints | Selected ChatGPT PDF intake and completed raw-asset storage are absent |
| #57 remote MCP                         | HTTP/JWT/resource/scope/revocation boundary                          | Citation sessions still need owned project binding                     |
| #58 integration/workspace/jobs         | Narrow fixes, project/source screens and job patterns                | Not a blanket merge or a PDF/GitHub ingestion worker                   |
| #131 references                        | Reviewed transport/TEI primitives where useful                       | Bibliography extraction alone lacks manuscript body/page mapping       |

Test identity mismatch/revocation; foreign projects/snapshots; expired file access; concurrent retry;
cancellation/restart and late-job ordering; changed sources/replayed decisions; partial/scanned PDF;
ZIP path/expansion bounds; disconnected/deleted sources; unavailable evidence; actual UI fallback.
Keep logs content-free and demonstrate one failure.

For atomic import, inject failure after asset staging and during database association. No partial
project/source/snapshot/job may become visible; an existing attach target stays unchanged. Staged
assets follow bounded cleanup/retention rules. Failure after commit but before response must return
the same committed receipt on retry, rather than create a second project.

Jad keeps PDF/TeX/exports/revisions of a paper in one family split. Mutated evaluation inputs must
not expose an unmodified original through another PDF, connected repo or refresh. Track ingestion
failures separately and in end-to-end denominators. Fixtures prove plumbing, not model quality or
real human acceptance. Freeze contracts/input access before held-out comparisons.

No paid inference in host/CI. Current OpenRouter allocation: USD 11; total project spending below
USD 100 including prior costs. Do not reset unknown charges or introduce paid services silently.
Normal protected-branch checks and approving collaborator review remain required.

## Primary references checked November 28

- [Authentication/profile](https://developers.openai.com/plugins/build/auth)
- [Plugin sign-in availability](https://developers.openai.com/siwc/chatgpt-plugin)
- [File inputs](https://developers.openai.com/plugins/reference#file-apis)
- [MCP server](https://developers.openai.com/plugins/build/mcp-server), [UI](https://developers.openai.com/plugins/build/chatgpt-ui), [actual client testing](https://developers.openai.com/plugins/deploy/connect-chatgpt)
- [GitHub permissions](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app)
- [Overleaf Git](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration), [GitHub sync](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/github-synchronization)
