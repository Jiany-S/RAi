# Selected Overleaf ingestion — issue #44

This module implements an offline-tested provider reader and a functioning bounded
manual ZIP reader. The parent document service exposes authenticated manual upload
and durable manual document ingestion. The Git reader itself creates no connections,
users, approvals, document records, HTTP routes, schedules or external edits.
Production Git access remains disabled until the trusted resource host and reviewed
connection/document wiring exist.

## Supported connection and eligibility

Checked against official documentation on November 13, 2026:

- Overleaf Cloud Git integration requires eligible premium access. Individual,
  group or institutional eligibility and project access must be confirmed for the
  approved test account. Premium project owners enable Git for collaborators;
  premium users can use Git for projects they can access. See
  [Overleaf Git integration](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration)
  and [premium features](https://docs.overleaf.com/getting-started/free-and-premium-plans/premium-features).
- Access uses a user-generated Git authentication token and username `git`. Account
  Settings lets the user create/delete tokens. Tokens expire after one year and
  can access multiple projects;
  RAi must separately authorize each selected project. Password login is obsolete.
  See [Overleaf token guidance](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration/git-integration-authentication-tokens).
- This adapter accepts only the exact spelling
  `https://git.overleaf.com/<24 lowercase hexadecimal project ID>`. It rejects even
  a URL containing the documented `git@` userinfo: the application supplies the
  username separately. No OAuth, account discovery or Server Pro support is claimed.

The eventual protected connection form should collect the selected URL and token
privately through the reviewed credentials service. Never put a token in a chat,
issue, PR, command line or log. On revocation, destroy RAi credentials immediately,
stop access and instruct the user to delete the corresponding token in Overleaf
Account Settings. No programmatic provider-token revocation is claimed.

## Reader and ownership boundaries

`readSelectedOverleaf(request, host)` requires a trusted server-side
`assertAuthorized` callback. It must reload the current actor, owned project,
selected connection/project allowlist and revocation epoch. It runs before network,
before/after each command, and before returning bytes. `token()` must resolve only
through the reviewed credentials service. Neither callback may be supplied from
an HTTP/MCP body or a model tool. Caller errors become generic safe failures.

Results contain `provenance`, `sourceId`, `revision`, `observedAt` and bounded
`files[{path, bytes, mediaType}]`. Git provenance is `overleaf_git`, source identity
is the exact selected project ID, and revision is the resolved 40-digit commit.
The parent document service must normalize bytes, preserve commit/path locators,
bind owner/connection/project, compute content hashes and recheck authority in the
same transaction that commits durable versions. Repeated commit reads retain the
same revision for that service's idempotent deduplication. This module does not
claim database deduplication, two-user isolation or atomic revocation protection.

`readManualProjectZip(bytes, {signal})` returns `manual_zip` provenance with an
archive SHA-256 revision/source identity. It requires no connection token. The
caller still authorizes the owned manual upload and enforces request-body limits
before buffering. Manual identity never impersonates a live Overleaf commit.

Both readers emit only `.tex`, `.bib`, `.txt` and `.md` UTF-8 files. Binary content,
NULs and Git LFS pointers in selected text fail closed. Paths reject traversal,
absolute/Windows separators, controls, encoded delimiters, hidden components and
case collisions. Hidden project files currently reject the import, including
`.gitignore`/`.gitattributes`; this deliberately narrow subset is a visible
unsupported-content restriction. Scripts, build definitions and images are not
returned. TeX directives remain inert untrusted source text; never compile them
or treat their instructions as application authority.

## Git execution gate

There is deliberately **no unrestricted native-process fallback**. The injected
`IsolatedGitHost` is a trusted infrastructure port, not a completed sandbox.
Missing host configuration fails closed before reading a token. Before enabling
Git, implement and security-review a host that:

1. Resolves only `git.overleaf.com`, restricts egress to the selected validated
   public IPv4 on port 443, and preserves normal TLS certificate/hostname checks.
   Private, reserved and mixed public/private answers fail. IPv6-only deployments
   are unsupported. DNS pinning uses `http.curloptResolve`; the host network policy
   must also enforce this restriction, including other URLs a malicious Git server
   could advertise. Disable proxies and all inherited network/Git environment.
2. Creates a fresh private directory with no mount/parent repository access, no
   user-supplied Git config, no inherited environment or templates, and a trusted
   patched Git executable/helper installation. Only required platform environment
   may be added; never inherit `GIT_*`, trace, proxy, credential or loader settings.
   Pass supplied secret environment values without logging, telemetry, crash dumps
   or persistence. The Authorization header exists only for the fetch process.
3. Enforces a hard **64 MiB aggregate writable-storage quota** plus explicit inode,
   memory, CPU, process and output ceilings, a **30-second total deadline**, and
   cancellation by killing the complete process tree. Cap network transfer too.
   Deadline includes DNS, setup, every command and teardown; per-command reset of
   the 30-second deadline is insufficient. stdout must honor each supplied byte
   cap before buffering; discard stderr and sanitize host failures. A timer or
   periodic directory-size check alone does not provide a hard disk bound.
4. Destroys all child processes and the private directory on success, error,
   timeout, cancellation and worker restart. No raw command exception escapes.

The adapter supplies only bare init, shallow remote-HEAD fetch, revision resolution,
recursive tree listing and raw blob reads by object hash. Git's documented
[single branch](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration/advanced-git-operations)
now uses `main`; older repositories may use `master`. The fixed refspec
`+HEAD:refs/rai/selected` follows that selected remote's default and writes only the
private local ref, then verifies a 40-digit commit. Synthetic main-only and
master-only fixtures cover this compatibility boundary. No arbitrary
branch/ref/options are accepted. Depth one limits history
but **does not cap pack download or disk expansion**; that is why a hard resource
host is mandatory. There is no checkout, submodule/LFS expansion, push or build.

All commands disable system/global configuration, templates, hooks, credential
helpers, fsmonitor, proxy, redirect following, recursive submodules, automatic GC
and replacement objects. Only HTTPS protocol is enabled, TLS verification remains
on, and the selected hostname is pinned. Raw `cat-file blob` does not run checkout
filters/textconv. Repository content is never repository configuration: bare init
creates the sole local config in the fresh private directory. See the official
[Git configuration reference](https://git-scm.com/docs/git-config) for hooks,
redirect and DNS-pinning behavior.

## Bounds and ZIP handling

| Boundary                                             | Limit      |
| ---------------------------------------------------- | ---------- |
| Entries / Git tree entries, including skipped inputs | 500        |
| Selected text file                                   | 1 MiB      |
| Total returned text                                  | 8 MiB      |
| Uploaded compressed archive                          | 8 MiB      |
| Declared expanded archive, including skipped files   | 16 MiB     |
| Per-entry compression ratio                          | 100:1      |
| Git tree metadata stdout                             | 256 KiB    |
| Git isolated writable storage (host enforced)        | 64 MiB     |
| Total reader time                                    | 30 seconds |

ZIP parsing uses pinned `yauzl` 3.4.0, with lazy entries, strict filenames and
entry-size validation. Nothing is extracted to the filesystem. Reject Unix
symlink/device/special types, encryption, unsupported compression, duplicate paths,
unsafe names and oversized headers before opening streams. Inflate selected text
one entry at a time with live byte checks and verify actual length and CRC32 using
Node 24's `zlib.crc32`. Hash a private copy of uploaded bytes to avoid caller
mutation. A request cancellation closes the archive and active stream. Unselected
binary payloads are not inflated, but their declared size/ratio still count.

## Requirement and evidence matrix

| #44 requirement                         | Implemented evidence                                                                     | Remaining gate                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Current eligibility/token guidance      | Official links above, checked November 13                                                | Actual approved eligible test account/project                                |
| Exact selected endpoint / SSRF          | URL and public-address rejection tests; fixed pinned HTTPS command plan                  | Resource-host network enforcement / live TLS probe                           |
| Inert bounded Git read                  | Commit/tree/blob fixtures; main/master default-HEAD compatibility; command/secret checks | Reviewed resource-host implementation and native isolated probe              |
| Manual ZIP path/bomb/symlink protection | Real synthetic archives; hostile/corrupt/size/CRC fixtures; authenticated upload route   | Approved staged upload and durable manual journey                            |
| Owned selection / revocation            | Server authority callback before/after each operation; in-flight rejection fixture       | Reviewed merged identity/connection/document contracts; atomic durable write |
| Changed commit exactly once             | Stable provider commit identity                                                          | Parent database dedup/reconnect/revoke and actual eligible Git acceptance    |
| No external edits / secret leakage      | No push/checkout/build; generic errors; token absent from argv and non-fetch environment | Review host logging/crash policy and credential-service lifecycle            |

Evidence is **offline**, synthetic, read-only provider behavior. No real account,
token, private project, hosted connection or live Overleaf Git read was used.
Manual ZIP success does not satisfy the mandatory eligible Git journey.

## November 13 integration audit

The provider enum and shared connection storage alone do not make a live Git
journey. At the audited baseline, `connections/http.ts` offers OAuth begin/callback,
`documents/http.ts` starts Google connections and manual uploads, `connected.ts`
composes Google document access, and `sync/worker.ts` plus `sync/postgres.ts` dispatch
and authorize only Google. No runtime calls `readSelectedOverleaf`. Overleaf still
needs a protected token-link operation, selected-project read/document wiring,
and provider-aware sync dispatch. Those are implementation work, independent of
the external gates below; each must receive owner/epoch/revocation tests before
being described as complete.

| Gate                                            | Owner and next action                                                                                                                                                                       | Fail-closed state until evidence exists                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Protected linking and document/sync integration | Amir / implementation owner: finish reviewed server-only token, selected-project, durable-write and sync wiring                                                                             | No live Git route or scheduled Overleaf dispatch is claimed                                      |
| Resource isolation host                         | Deployment/security owner (team must nominate): approve a concrete host satisfying the network, hard-quota, process, deadline and cleanup requirements above; run native hostile probes     | No unrestricted subprocess or Docker fallback; missing host rejects before token resolution      |
| Eligible provider acceptance                    | Approved Overleaf account/project owner: confirm Git eligibility, select an authorized disposable project, and privately link their own token through the reviewed form                     | No account, subscription or token is created or requested by this audit; no live pass is claimed |
| Durable staging acceptance                      | Amir with staging owner: verify two-user isolation, duplicate commit deduplication, changed-commit ingestion, revoke/reconnect and cancellation against PostgreSQL and the eligible project | Synthetic fixtures and manual uploads remain separate from live Git evidence                     |

The November 13 compatibility correction changes the fixed fetch source from
`refs/heads/master` to `HEAD`. Before the correction, the new main-only fixture
failed; after it, all four scoped Overleaf test files passed (80 tests). This proves
the command contract in the injected offline host, not native resource isolation
or provider acceptance.

Local verification uses Node 24.15.0 and the integration worktree's pinned
dependency installation through this worktree's `node_modules` junction. Scoped
TypeScript, ESLint, Prettier and Overleaf Vitest commands are required before the
local commit; report their final counts with the commit. Full repository CI,
PostgreSQL and real provider staging remain independent release gates.
