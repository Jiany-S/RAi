# Repository map

The active product is citation review. Start in the [root README](../README.md);
[the delivery plan](delivery-plan.md) owns capability and acceptance status.

```text
RAi/
├── .github/                        # required CI, PR template and code owners
├── config/                         # public example configuration, never credentials
├── deploy/                         # citation host deployment and restricted database roles
├── docs/
│   ├── README.md                   # current guides, research and results index
│   ├── evidence/                   # public measured-run summaries with explicit limits
│   ├── retrieval-study/            # Jad's scoring/runbook/report kit
│   ├── adr/                        # design decisions; 0015–0017 cover current review/intake
│   └── history/                    # retained consolidation and platform history
├── plugins/rai-citation-review/    # host-facing citation review skill and policy
├── src/
│   ├── citation-projects/          # owned intake, snapshots, authenticated review and exports
│   ├── references/
│   │   ├── bibtex/, latex/         # bounded selected-project parsing, no TeX execution
│   │   ├── audit/                  # gap proposals, evidence artifacts and citation previews
│   │   ├── retrieval/              # source corpus, lexical search and acquisition ledger
│   │   ├── review/                 # cited claims, paragraph/assertion coverage and revisions
│   │   └── resolve.ts             # publication identity resolution and provenance
│   ├── connectors/                # scholarly indexes and retained provider adapters
│   ├── review-ui/                 # loopback panel, evidence adapters and source snapshots
│   ├── mcp/                       # explicit local tool profiles; not implicit hosting
│   ├── identity/, security/        # managed authentication and shared security boundaries
│   ├── db/                        # schema, immutable applied migrations and repositories
│   └── models/                    # explicit experiment adapters and shared spend accounting
├── evals/
│   ├── agents/                    # bounded experimental controllers and capture utilities
│   ├── retrieval-study/           # capture conversion, freeze checks, scoring and rehearsal
│   ├── prompts/, datasets/        # versioned evaluation inputs and profiles
│   └── runners/                   # current review runners and retained legacy evaluations
├── tests/                         # unit, HTTP/MCP, security, failure and real PostgreSQL checks
├── scripts/                       # validation and isolated runtime/offline rehearsals
├── results/README.md              # generated result policy; run outputs are ignored
├── Dockerfile                     # default citation host; explicit historical legacy target
├── docker-compose.yml             # PostgreSQL; historical app requires --profile legacy
├── package.json                   # Node 24+, pinned pnpm and explicit legacy: commands
└── pnpm-lock.yaml
```

The evaluator, local source profile, experimental acquisition and owned host expose distinct
contracts. Their presence in one tree does not establish hosted integration or a completed pilot.

Earlier Radar/Inbox/Scout implementation remains for reusable infrastructure and regression
reproduction, including `src/workflows/`, `src/scout/`, `src/email/` and their platform composition.
Its plans and evidence are indexed in [the platform archive](history/platform/README.md).
Dependencies, builds, private drafts, credentials, local worktrees and `.tools` evidence are not
part of this tracked map. Frozen historical runs refer to their original code pins.
