# Amir's contribution review — 2026-10-15

Scope: OpenAlex retrieval (#4 / merged PR #10), cancellation dispatch guard (merged PR #11),
and authorized EML ingestion/triage (#5 / PR #14). Reviewed published head 36d1bdd against main
413fb19, current source/contracts/docs, failure tests, migration SQL and future EmailLookup usage.
This is a Codex-assisted self-review, not independent teammate approval. New corrections remain local;
GitHub has not received them. PR #14 was open with no review findings at the start of this check.

## Confirmed defects and local fixes

| Finding                                                      | Reproduction and impact                                                                                                                                                                                                                                                         | Correction                                                                                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| P2: DOI control characters can change identity               | `10.1234/paper` followed by NUL or SOH passed validation; URL parsing removed the suffix control and returned a different identity with incomplete=false. Internal control/DEL characters also passed.                                                                          | Reject control characters before constructing a resolver URL; omit invalid DOI and mark metadata incomplete.                          |
| P2: malformed API UTF-8 becomes apparently complete metadata | A 200 JSON response containing byte 0xff inside a title decoded to the replacement character and returned status complete.                                                                                                                                                      | Decode UTF-8 fatally; malformed bytes produce OUTPUT_INVALID through existing safe error/partial-result behavior.                     |
| P2: finite page costs can overflow total usage               | Two finite Number.MAX_VALUE cost values returned costUsd=Infinity, outside the shared usage contract. This is a malformed-number boundary, not an observed OpenAlex bill.                                                                                                       | Treat a nonfinite sum as unknown and omit the total; preserve valid paper evidence.                                                   |
| P2: transfer encoding bypasses EML newline validation        | Q/B encoded header words could introduce CR/LF into a decoded Subject; encoded body text could contain a bare CR even though raw bare CR was rejected. These values stayed untrusted and did not create real headers or grant tools, but violated the restricted input profile. | Reject CR/LF in decoded header words and bare CR in decoded text. Preserve valid encoded CRLF body lines and ordinary folded headers. |

Ten regression cases failed against the published code and passed after these small corrections.
A positive case also checks valid encoded CRLF body lines and an 80,000-character base64 body.
No architecture rewrite, new dependency or migration change was needed.

## Additional checks

- Added a real upgrade test: apply only the existing 0000/0001 migrations, persist a project,
  apply 0002 and replay migration checks, verify the project is unchanged, then import/read EML.
- Strengthened SQL association testing in both directions: foreign-owned project and foreign-owned
  email references are rejected by composite foreign keys.
- Rechecked core actor/project/attestation enforcement, duplicate imports and concurrent races,
  explicit project links, getOwned compatibility with Jad's offline drafter, stale version handling,
  cancellation before dispatch/after awaited lookup/while waiting on a DB row lock, and log privacy.
- Reviewed fixed OpenAlex destination, redirect refusal, credential handling, request/body/page/retry
  limits, 429 Retry-After handling, stream faults, unknown costs and explicit live/offline separation.
- No ownership bypass, email-send path or content-driven network/tool capability was found in the
  reviewed scope. This is bounded review evidence, not proof against every possible future defect.

## Executed evidence

Final `npx --yes pnpm@10.32.1 verify` passed: typecheck, ESLint, formatting, **306 default tests +
12 PostgreSQL tests = 318 tests**, unchanged four-case synthetic smoke and production build.
This adds twelve tests to the prior 306-test branch. Node 24.15.0, pnpm 10.32.1. Docker was initially
stopped; a normal start restored it. No reset, credential rotation or existing user database mutation was
performed. Integration runs used disposable PostgreSQL 17 containers; upgrade data was synthetic.
The production dependency audit (`npx --yes pnpm@10.32.1 audit --prod`) reported no known
vulnerabilities at execution time. This does not establish absence of undisclosed vulnerabilities.

Fresh anonymous live OpenAlex search `cell segmentation microscopy`, limit 3, returned complete,
no warnings, one request, zero retries, API-reported costUsd 0.001. Real IDs:

- https://openalex.org/W2158453778
- https://openalex.org/W3201820946
- https://openalex.org/W2141122227

Raw public retrieval output is ignored under .tools/openalex-review-live.json. No private project
text or API key was supplied. This verifies retrieval, not scientific relevance/ranking quality.

Current [OpenAlex authentication](https://help.openalex.org/api/authentication/) and
[paging documentation](https://help.openalex.org/api/paging/) confirm Bearer authorization is supported
and anonymous cursor access stops after the first page; following cursors needs a free key. The
connector already fails safely on denied access; documentation now calls out the key requirement.
No new keyed live test is claimed.

## Direction and remaining integration work

The reviewed work fits the sprint scope: small shared backend services, transparent deterministic
triage, owned PostgreSQL storage, untrusted source data and no send capability. Restricted MIME
compatibility is intentional and documented; it is not a full arbitrary-mailbox importer. Caller
attestation is not independent consent evidence. Real-data governance requirements still apply.

Before the full MVP is represented as complete:

1. Review the local fixes and update PR #14; Jiany reviews the additive EML contract/migration.
2. Jiany/Jad should resolve [Radar retrieval status](proposals/radar-retrieval-status.md) before
   production wiring. The connector reports partial evidence, but the current Radar workflow drops
   status/warnings because its output DTO lacks them. This is a known integration gap outside Amir's
   provider; the proposal already tracks it. Do not present partial retrieval as complete success.
3. Complete draft/review persistence, atomic single-use human-proof consumption and production
   bindings. The pure helpers/validators are not a completed transactional approval workflow.
4. Run the joint REST/MCP end-to-end demo and keep synthetic/live/model claims separate. Expert-labeled
   triage/Radar quality evaluation remains pending; passing engineering tests does not establish it.

No dashboard, OAuth, external communication, training or new infrastructure was added by this review.
