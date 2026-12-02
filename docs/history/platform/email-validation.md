# Issue #5 — EML acceptance and validation

Executed 2026-10-11 on Node 24.15.0, pnpm 10.32.1 and Docker Linux Engine 29.8.2.
Base: main bc79e23743257266c789d75a467d7baa013c38ea. Local branch: feat/eml-ingestion.
Evidence below refers to the local implementation diff, before its review/push; no GitHub CI or
human approval is claimed. AI-assisted implementation and validation with Codex.

## Acceptance mapping

| Requirement                                                   | Implementation and evidence                                                                                                                                                       |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorized import, category/priority/project match/provenance | Shared importEmail binding in production composition; parser/triage tests plus real REST-to-MCP PostgreSQL import                                                                 |
| Core ownership and authorization, not just adapters           | Importer validates authorized:true, actor and current owned project; transaction locks/checks owner/version; direct-call foreign/missing/forged/stale regressions                 |
| Bounded MIME/header decoding and safe binary rejection        | Strict UTF-8 byte/header/part limits, encoded-word/base64/quoted-printable validation, narrow supported MIME profile; malformed/oversized/binary/unsupported regressions          |
| Owner-scoped stable duplicate ingestion                       | Unique owner+normalized identity; real five-way concurrent imports yield one new message and four duplicates; identical provenance survives pool restart                          |
| Explicit project association                                  | Second project cannot read email before an authorized reimport; independent owners receive independent IDs; composite SQL foreign keys reject cross-owner links                   |
| Untrusted content and deterministic cited explanations        | Shared untrusted email/explanation DTOs, exact field/term category signals and project fact provenance; synthetic injected instructions never provide attestation or capabilities |
| No execution, fetch, send or confidential logging             | HTML discarded, attachments rejected, fetch spy remains unused, actual HTTP logs omit body/subject/addresses/private headers and tokens, /send returns 404                        |
| Cancellation and persistence safety                           | Pre-cancelled import never writes; real blocked project-lock import is cancelled, resumed and rolls back without adding a message row                                             |
| Reproducible synthetic evidence                               | Versioned research/injection EML plus development manifest; actual demo-email command executes REST and compiled MCP, confirms duplicate identity and rejects missing attestation |
| Own feature branch/PR                                         | feat/eml-ingestion under Amir's account; publication authorized on 2026-10-15. Teammate contract/migration review is still required.                                              |

## Executed checks

`npx --yes pnpm@10.32.1 verify` passed:

- Typecheck, ESLint and Prettier check.
- 149 default tests across unit, e2e, security and failures.
- 11 real PostgreSQL integration tests, including four new email cases. Disposable PostgreSQL 17
  containers run migration replay, REST/MCP storage, owner isolation, concurrent deduplication,
  stale repository rejection and transaction cancellation. Containers are stopped by cleanup.
- Four unchanged synthetic parity smoke cases, then TypeScript production build.

Total: **160 tests**; 59 new EML tests (16 unit, 32 failure, 7 security, 4 integration) and 101 existing
tests. Docker was unpaused by Amir before database validation. The first full attempts exposed
generated-file formatting, permissive library date handling and priority-header mapping; these were
corrected with regressions before the final successful run.

`npx --yes pnpm@10.32.1 audit --prod` reported no known vulnerabilities at execution time. Locked
MailParser 3.9.38 and @types/mailparser 3.9.0 are the only new direct packages; lockfile changes are
additive. No paid provider or real email was used. Existing migrations 0000/0001 and their snapshots
have no diff. Migration 0002 puts supporting unique indexes before composite foreign keys.

## Executed demonstration

The actual `scripts/demo-email.mjs` command ran with temporary synthetic local credentials and a
disposable PostgreSQL database. REST used production composition; MCP launched the compiled
dist/mcp/main.js stdio entry point. It returned category research, priority high, projectMatch true,
stable email ID and duplicate true on reimport. A missing-authorization MCP call was rejected.
Only synthetic IDs and result/check metadata were printed. Temporary .env was removed; no existing
user credential file was overwritten. Local validation helper/runtime files remain ignored under .tools.

From a clean checkout: follow README install/auth/migrate/build/REST instructions, then run
`pnpm demo:email`. Each run adds a synthetic project; message deduplication remains owner-scoped.

## Review notes and limits

Review [email-import.md](email-import.md), production composition, shared projectMatch/provider changes
and migration 0002. Jiany coordinates the sequential migration with Jad's future draft/review tables.
The output email DTO is unchanged; the importer exposes an owned project/email repository read for
future drafting. The new projectMatch field is required in import results.

This remains a restricted EML importer: UTF-8/ASCII plain text or simple alternatives; HTML-only,
attachments, nested messages, other charsets and malformed MIME are rejected. Sender is unverified;
authorized:true is a caller attestation, not third-party consent proof. Matching/triage is a transparent
keyword heuristic with no expert/held-out quality result. Real-data consent, retention and storage
requirements remain governed by data-governance.md. No mailbox, model, Radar or drafting/review
implementation is claimed by the original EML change. Publication status is updated below.

## Compatibility follow-up — 2026-10-15

Refreshed the unpublished branch onto main 413fb193582a113546e749c8b0074053494a660e, including
merged PRs #11–#13. Preserved both the AWS SDK and MIME parser lock entries and both sets of failure
documentation. The PostgreSQL repository and test double now implement Jad's shared
EmailLookup.getOwned interface, replacing the earlier local get method. A real PostgreSQL test
checks that an imported email can be read through EmailLookup and consumed by generateDraft in
offline_template mode, preserving owner isolation. This is helper interoperability, not persisted
draft/review workflow completion. The original validation results above are historical; current
verification is recorded below. Independent teammate review remains pending.

Current checks passed: typecheck, lint, formatting, 295 default tests, 11 PostgreSQL integration
tests (306 total), production build, unchanged four-case smoke and Jad's synthetic Radar evaluation.
The first pnpm verify attempt stopped at integration because Docker Desktop was not running.
A normal docker desktop start restored the engine; pnpm test:integration then passed all 11 cases.
Smoke/eval/build were executed separately after that initial verify stopped; no uninterrupted full
verify pass is claimed for this follow-up. No database reset or user credential change was needed.
Amir authorized publication on 2026-10-15. A final uninterrupted
`npx --yes pnpm@10.32.1 verify` passed before publication: typecheck, lint, formatting,
295 default tests, 11 PostgreSQL integration tests (306 total), four-case smoke and build.
The EML implementation is ready for PR review; no GitHub CI pass or merge is claimed here.
Local .env files containing development credentials remain Git-ignored and outside the PR.
