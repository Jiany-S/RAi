# ChatGPT citation-review UI handoff

Start UI work from [PR #194](https://github.com/Jiany-S/RAi/pull/194), whose head branch is
`codex/chatgpt-native-prototype`. It contains the embedded ChatGPT implementation. The historical
loopback demo and project website are separate surfaces.

The verified runtime checkpoint is `365177d50e10bb932cd4005b68fc80ee68661f1b` (December 4, 2026).
Later commits may add handoff documentation or pending fixes; the evidence below remains pinned
to that checkpoint until a new revision is actually checked.

At this publication correction, staging was independently confirmed on the narrow hotfix
`4e22c2f9b823b1fda9b379d2e1740846bde0fe80`: its successful deployment at 11:11:50.715Z and
post-deployment snapshot at 11:15:09.135Z precede the public GitHub trial. A fresh read-only
snapshot at 12:16:38.564Z confirmed unchanged three-service hashes/pins, regional flag/hosts
and health/readiness. This hotfix retains the v3 UI; the newer interface is not yet deployed.
The [hotfix CI](https://github.com/Jiany-S/RAi/actions/runs/47320349002) and its 126 live HTTP checks
are separate from the final candidate's gates. Earlier PDF/ZIP/native fixture artifacts below
remain attributed to `365177d`.

The PR includes source-layout recovery `258288b`/`a97485d`, review design
`d145587`/`72e7400`/`087fe70`, source guidance `da7b611`, accurate download feedback `ffa25d5`,
and delivery preference `8dfe14d`. Consolidated #187 ancestry is preserved; `2ad8116` had the
same tree as `555a569`, whose [CI 47322623193](https://github.com/Jiany-S/RAi/actions/runs/47322623193)
passed. The final publication includes later reviewed children and needs its own full checks.

Source boundary fixes keep qualified uploads in their supplied folders and prevent conditional
TeX declarations/conditional-only descendants from authorizing recovery. A `\newif` declaration
is not itself an open conditional. The original 34-control review and its first failure remain
retained. Grouped/conditional `\endinput` compatibility is fixed by `2ee7bef`/`4e24b0e`:
independent review passed 68 controls (34 new, 34 prior reruns), with four successful first
XeLaTeX calls. Other 275 runtime blobs match `555a569`; 46 earlier combined controls are
explicitly reused, not represented as newly rerun. This is AI staging-validation review,
separate from code-owner/human approval.

Delivery child `8dfe14d` passed 23 independent bridge/link/privacy/refusal/stale/portability
controls. A trusted ChatGPT direct-download helper becomes the initial one-click choice when
available; generic MCP hosts remain native-first. There is one attempt and no automatic fallback
after refusal. Earlier host failures stay recorded. The new default is pending native testing.

Publication checks passed 282 focused tests across 17 files, server/UI typecheck, full
lint/format/diff checks, static UI build and preview generation. Full aggregate verification,
actual CI execution-tree proof and fresh native tests remain gates for this final publication.

## Get the code and run the focused checks

Use Node 24+ and **pnpm 10.32.1**, as pinned in `package.json`.

```sh
git fetch origin codex/chatgpt-native-prototype
git switch -c codex/your-ui-branch origin/codex/chatgpt-native-prototype
pnpm install --frozen-lockfile
pnpm build:chatgpt-ui
pnpm typecheck
pnpm exec vitest run --project unit tests/unit/chatgpt-review-client.test.ts tests/unit/chatgpt-review-presentation.test.ts tests/unit/chatgpt-host-bridge.test.ts tests/unit/chatgpt-artifact-links.test.ts
pnpm exec vitest run --project security --project e2e tests/security/chatgpt-resource-transport.test.ts tests/security/chatgpt-downloads.test.ts tests/e2e/chatgpt-review-ui.test.ts
```

These component, bridge and HTTP-boundary checks use controlled inputs and require no identity
secrets, research manuscripts or paid model API key. `pnpm build:chatgpt-ui` produces
`dist/chatgpt-review/review-app.html`. Opening that file alone is not a complete visual preview:
the production entry point expects an MCP Apps host.

For a portable, clearly synthetic preview of the actual component:

```sh
node scripts/preview-chatgpt-review.mjs
python -m http.server 8874 --bind 127.0.0.1 --directory .tools/native-review-design-preview
```

Open `http://127.0.0.1:8874/index.html`. The generated light/dark and narrow/wide examples use
local simulated decisions; they make no backend or model calls and need no OAuth configuration.
Serve only that generated directory, not the repository or unrelated local artifacts. Stop the
server with Ctrl+C when finished. See [preview scope and design notes](chatgpt-native-review-design.md).

Actual ChatGPT checks use a separately authorized development app/account; do not copy another
person's OAuth tokens, cookies or private deployment configuration to make the component run.

For complete validation, start Docker with Linux containers and have Python 3 available, then run:

```sh
pnpm format
pnpm verify
```

On Windows, preserve the repository's LF bytes when cloning and use UTF-8 for Python
(`$env:PYTHONUTF8 = '1'` in PowerShell). A local visual fixture or green unit suite is distinct
from an authenticated ChatGPT journey.

## Where to work

| File                                                                           | Responsibility                                                                                                   |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| [`client.ts`](../src/chatgpt-review/client.ts)                                 | Finding layout, exact passages, navigation, decisions, intake and recovery UI.                                   |
| [`styles.ts`](../src/chatgpt-review/styles.ts)                                 | Host-theme tokens, spacing, typography, responsive layout and focus states.                                      |
| [`contracts.ts`](../src/chatgpt-review/contracts.ts)                           | Strict private panel/view schema. Coordinate changes with the service projection.                                |
| [`entry.ts`](../src/chatgpt-review/entry.ts)                                   | MCP Apps connection, host theme/display context and optional ChatGPT helpers.                                    |
| [`host-bridge.ts`](../src/chatgpt-review/host-bridge.ts)                       | Private metadata, app-only tool calls, file helpers and delivery diagnostics.                                    |
| [`ui-resource.ts`](../src/chatgpt-review/ui-resource.ts)                       | Static resource cache key and compatible saved-card aliases.                                                     |
| [`service.ts`](../src/chatgpt-review/service.ts)                               | Current-source projection, evidence/proposal validation and saved decisions. Keep authority changes coordinated. |
| [`build-chatgpt-ui.mjs`](../scripts/build-chatgpt-ui.mjs)                      | Self-contained browser bundle; no private data belongs in the static HTML.                                       |
| [`chatgpt-review-client.test.ts`](../tests/unit/chatgpt-review-client.test.ts) | Actual component/controller behavior through a controlled DOM seam.                                              |

The new [`presentation.ts`](../src/chatgpt-review/presentation.ts) module contains human finding
labels, explanation summaries, qualification grouping and safe public source links.

The design direction is a readable sequence: **what needs attention → why → exact manuscript and
source evidence → proposed edit → decision**. Use ordinary labels rather than issue-enum slugs.
Keep the model's assessment separate from quoted source text. Put long hashes, receipt/replay
codes and extraction detail in accessible disclosure while keeping meaningful identity and
evidence limits visible. Source links must refer to the actual inspected source/page; never
manufacture links from model prose or infer a DOI/arXiv equivalence.

## Suggested split for the two UI contributors

- One contributor owns layout, copy, spacing, typography and light/dark appearance in
  `client.ts`/`styles.ts`.
- The other owns interaction and accessibility: keyboard/focus, compact layouts, source links,
  loading/empty/error states, save feedback and the corresponding component/bridge checks.

Agree on a shared checkpoint before editing the same files. Use a small branch from this PR's
head and keep a PR dependency explicit. The clean follow-up checkpoints above are included;
other unfinished work remains isolated and must not be copied or committed by another contributor.

Keep these behavior guarantees while improving presentation:

- Exact manuscript/source passages remain exact. A highlighted quote or model support label is
  not independent scientific verification.
- Accept stays disabled when the existing validation says a correction is unsupported or
  ambiguous. UI copy cannot create approval or bypass a version/source fence.
- Show a decision as saved only after storage confirms it. An old conversation card is a
  snapshot until the current saved state is checked; reopening must preserve recorded decisions.
- Only accepted source changes enter an export. PDF mode exports page-anchored recommendations
  and preserves the original PDF.
- Temporary native-file references, app capabilities and one-use download URLs stay private.
  Public static resources contain no manuscript data, identity or credentials.
- Keep explicit download recovery after incomplete host delivery. Do not silently switch delivery methods
  after a cancelled, denied or failed request.

A rendered-paper viewer is deferred. Improve the exact text/evidence presentation and real source
links first; a renderer adds a separate loading, authorization and performance path.

## What is verified, and what still needs work

The [sanitized engineering checkpoint](evidence/chatgpt-native-engineering-365177d.json) records
the scope and hashes without private conversation links, file IDs, tickets or local credentials.
The [tiny synthetic input and actual accepted export](evidence/native-chatgpt-365177d/README.md)
are included so collaborators can inspect the exact source difference or compile the example.
The [PDF report evidence](evidence/chatgpt-native-pdf-365177d.json) and
[supplied-source ZIP evidence](evidence/chatgpt-native-zip-support-365177d.json) summarize later
independent checks at the same live pin. They contain hashes and scoped results, without
private conversation links, user paths or full manuscript/source quotations.
The [bare public GitHub trial](evidence/chatgpt-native-public-github-4e22c2f.json) separately
records 17/17 reviewed units and a saved static findings report at the later `4e22c2f` hotfix;
it claims no accepted edits. Its original `365177d` label is retained in the correction record.
The owned snapshot was created at 11:27:35.213Z and the report saved at 11:32:25.900Z. Attribution
is retrospective from deployment timing and fresh snapshots, not a per-request version stamp.

| Journey/check at `365177d`          | Observed state                                                                                                                                                                                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full local verification             | 2,638 application tests, 109 PostgreSQL integration tests, 28 Python tests and all 13 validation stages passed.                                                                                                                                                 |
| Required CI                         | [Run 47305945592](https://github.com/Jiany-S/RAi/actions/runs/47305945592), attempt 1, passed all real required steps.                                                                                                                                          |
| Deployed transport/static UI        | 126 read-only live checks passed; 34 matching JSON/octet tools and exact v3/v2/v1 static resources.                                                                                                                                                             |
| Native private-GitHub demonstration | Five selected original files imported; source evidence, Accept/Reject/Unresolved/Undo and saved-state recovery exercised. This does not attest to a complete remote repository inventory.                                                                       |
| Actual accepted project download    | Downloaded ZIP retained all five files; only the accepted 26-byte citation addition changed. All four first compiler commands passed without repairs or package installation.                                                                                   |
| Ordinary ZIP + supporting PDF       | A fresh clarified review produced the actual three-file export: one accepted citation and supplied bibliography entry only; 45 independent checks and four first compiler commands passed without repairs. The earlier ambiguous review is retained.            |
| Plain TeX + bibliography            | ChatGPT renamed `references.bib` to `references(1).bib`, leaving the original literal dependency unlinked. The included filename-layout recovery still needs a fresh native retry.                                                                              |
| Native PDF review                   | The actual downloaded recommendations report passed 26 independent checks: 1 Accept / 1 Reject / 1 Unresolved, exact source physical pages 1 and 6, and unchanged original PDF. Initial source failure is retained; the ordinary canonical-URL retry succeeded. |
| Public distribution/fresh account   | Not verified. The observed native checks use an existing connected development account.                                                                                                                                                                         |

The first local run at this pin passed application tests but could not start PostgreSQL because
Docker was stopped. That failure was retained; an unchanged full rerun after starting Docker
passed. Native delivery initially returned a host error, which does not establish cancellation
or denial. Explicit **Direct download**
produced the real file even though the in-app browser did not emit a download event; the actual
on-disk bytes and unrepaired compilation were checked.

The supplied-source ZIP required a fresh review after the author clarified attribution;
the earlier ambiguous review was preserved, with no in-place recovery claim. Its first
XeLaTeX/BibTeX/two XeLaTeX commands all exited zero; nonfatal empty-journal and inputenc warnings
remain recorded. The PDF report is recommendations only: independent artifact checks do not
rewrite the PDF or independently repeat the operator's browser clicks. These live results
apply to `365177d`, not the newly composed layout, guidance or feedback changes.

These are AI-operated engineering checks on a synthetic manuscript. Physical human acceptance,
scientific citation accuracy and improvement over competent vanilla GPT remain unmeasured.
Protected-main merge still requires the repository's real code-owner review and required checks;
this handoff does not create or replace that approval.
