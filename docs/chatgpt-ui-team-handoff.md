# ChatGPT citation-review UI handoff

Start UI work from [PR #194](https://github.com/Jiany-S/RAi/pull/194), whose head branch is
`codex/chatgpt-native-prototype`. It contains the embedded ChatGPT implementation. The historical
loopback demo and project website are separate surfaces.

The verified runtime checkpoint is `365177d50e10bb932cd4005b68fc80ee68661f1b` (December 4, 2026).
Later commits may add handoff documentation or pending fixes; the evidence below remains pinned
to that checkpoint until a new revision is actually checked.

The PR also includes these follow-up code checkpoints: source-layout recovery
`258288b`, the reading hierarchy/source-link design `d145587` with exact-link follow-up `72e7400`, and effective source-routing
guidance/typed provider recovery `da7b611`. Their focused checks passed before composition.
They still require combined verification and fresh native tests; staging remains on `365177d`.
The shared branch also preserves the separately reviewed save-acknowledgment fix `7f0dc6d`
and citation-template `\endinput` handling `b01f9cb` with boundary checks `4e22c2f`.

Source-layout checkpoint `258288b` is **not approved**. Independent review found two pending
fixes: explicitly qualified upload paths must stay in their supplied folders, and conditional
TeX declarations or conditional-only descendants must not authorize automatic recovery.
A `\newif` declaration is not itself an open conditional. The reviewed child fix is not yet
included; combined verification and a fresh native retry remain pending.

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
- Keep explicit download recovery after a host refusal. Do not silently switch delivery methods
  after a cancelled, denied or failed request.

A rendered-paper viewer is deferred. Improve the exact text/evidence presentation and real source
links first; a renderer adds a separate loading, authorization and performance path.

## What is verified, and what still needs work

The [sanitized engineering checkpoint](evidence/chatgpt-native-engineering-365177d.json) records
the scope and hashes without private conversation links, file IDs, tickets or local credentials.
The [tiny synthetic input and actual accepted export](evidence/native-chatgpt-365177d/README.md)
are included so collaborators can inspect the exact source difference or compile the example.

| Journey/check at `365177d`          | Observed state                                                                                                                                                                                |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full local verification             | 2,638 application tests, 109 PostgreSQL integration tests, 28 Python tests and all 13 validation stages passed.                                                                               |
| Required CI                         | [Run 47305945592](https://github.com/Jiany-S/RAi/actions/runs/47305945592), attempt 1, passed all real required steps.                                                                        |
| Deployed transport/static UI        | 126 read-only live checks passed; 34 matching JSON/octet tools and exact v3/v2/v1 static resources.                                                                                           |
| Native private-GitHub demonstration | Five selected original files imported; source evidence, Accept/Reject/Unresolved/Undo and saved-state recovery exercised. This does not attest to a complete remote repository inventory.     |
| Actual accepted project download    | Downloaded ZIP retained all five files; only the accepted 26-byte citation addition changed. All four first compiler commands passed without repairs or package installation.                 |
| Ordinary ZIP + supporting PDF       | Both original files imported, supporting physical-page evidence and findings saved. Attribution ambiguity correctly prevents unconditional acceptance in that case.                           |
| Plain TeX + bibliography            | ChatGPT renamed `references.bib` to `references(1).bib`, leaving the original literal dependency unlinked. The included filename-layout recovery still needs a fresh native retry.            |
| Native PDF review                   | Import, page-anchored text and saved findings work. The tested original-source lookup returned unavailable/no permitted receipts, so supported correction acceptance/export is still pending. |
| Public distribution/fresh account   | Not verified. The observed native checks use an existing connected development account.                                                                                                       |

The first local run at this pin passed application tests but could not start PostgreSQL because
Docker was stopped. That failure was retained; an unchanged full rerun after starting Docker
passed. Native delivery initially returned a host error/decline. Explicit **Direct download**
produced the real file even though the in-app browser did not emit a download event; the actual
on-disk bytes and unrepaired compilation were checked.

These are AI-operated engineering checks on a synthetic manuscript. Physical human acceptance,
scientific citation accuracy and improvement over competent vanilla GPT remain unmeasured.
Protected-main merge still requires the repository's real code-owner review and required checks;
this handoff does not create or replace that approval.
