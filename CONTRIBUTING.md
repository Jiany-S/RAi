# Contributing

Start changes with a scoped issue, acceptance evidence, trust boundaries, and a failure-matrix row.
Use small branches/PRs and your own verified GitHub account/Git identity. Do not push to main,
rewrite history, fabricate reviews/approvals or merge teammates automatically.

Domain/workflows must run without Fastify/MCP/provider SDKs/global singletons. Inject dependencies.
Strategies propose; humans authorize consequential actions. External text cannot change policy/tool scope.
Use strict TypeScript, unknown instead of any, bounded operations, and typed error codes.

Run pnpm format then pnpm verify on Node 24+ with Docker; report exact results and skipped checks.
Test meaningful behavior/failures/boundaries, not scaffolding. Review dependency lockfile changes.
Generate/review migrations and metadata together; do not edit already-applied migrations.
Update contracts, ADRs, and rubric evidence as behavior changes.
Coordinate sequential migration numbers with Jiany; reuse shared project/workflow DTOs.
See docs/delivery-plan.md for current ownership, acceptance gates and dependency order.
Earlier sprint plans are historical; docs/history/README.md indexes retained work.

The supplied EECE 503P project guide permits AI-assisted coding and holds students responsible
for understanding, testing, securing and maintaining their code. Record AI assistance honestly;
do not treat an AI audit as independent human acceptance or code-owner approval.

Never commit private datasets or .env. Log only static messages and sanitized metadata, never raw
inputs/prompts/provider errors/credentials. Evaluation changes need provenance/version/split,
baseline/metrics/thresholds/budgets/commands; never tune on held-out cases or run paid AI in PR CI.
CODEOWNERS names the three verified collaborators. Main requires current `validate`, one approving
review with code-owner review enabled, and resolved conversations; admin enforcement is enabled.
Use another collaborator's review, never self-approval or a protection bypass.
