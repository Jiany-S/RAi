# RAi publication preparation

This is a publication candidate, not a submitted or approved directory listing. A Plus staging
workflow passed with an uploaded supporting paper. Acceptance of this newer candidate,
recording, reviewer login, verified publisher, domain proof and approved provider-retention
disclosures remain separate evidence.

## Build the reviewable package

Use Node 24 and the pinned pnpm version. Run `pnpm publication:prepare` from a clean release
commit. Output goes below ignored `output/publication/`, with a deterministic plugin ZIP,
per-file hashes, the sample manuscript ZIP, eight review cases and a readiness report.
Only the native review and onboarding skills are included; the historical local-profile skill
is deliberately excluded because it has a different tool contract. No source checkout, private
environment, OAuth secret, reviewer password or account token belongs in the ZIP.

All package inputs are read beneath the invoked checkout's canonical root. Descendant
junctions/symlinks, including intermediate parent links, are refused before metadata or file
reads. Dotenv variants are refused even when ignored by Git; known public text is normalized
to LF for stable package bytes on Windows and Linux. Every public input must be a regular
file in the selected source HEAD. Commit new public files before packaging; ignored and
untracked files in allowed directories are rejected. Modified tracked files can be previewed
but keep the existing dirty-release submission blocker. Explicit private evidence receipts
do not need to be tracked and are never included in the public ZIP. Review the generated
file/hash manifest.

To change the origin, provide `--origin=https://... --issuer=https://... --client-id=...`
together for the reviewed release registration. A changed origin without either explicit OAuth
setting is refused before writing artifacts. Defaults describe the current staging registration;
the same canonical origin can keep those settings. `--out=output/publication/label`
chooses a fresh child directory. Existing different artifacts are never overwritten.
`--evidence=/private/path/evidence.json --for-submission` exits 2 until the prerequisites pass.
Directory-install acceptance is listed as an after-publication check and does not circularly
block submission. The readiness report is an evidence checklist, not an OpenAI approval or automatic verification
of someone else's account. A copied/edited receipt cannot substitute for the actual test.
Readiness exposes gate statuses and public package/binding metadata, without free-form gate
evidence. Keep the detailed `--evidence` receipt outside the shareable output directory.

Evidence schema `rai-publication-evidence@2` binds the candidate source commit, expected runtime
commit, endpoint, issuer, public OAuth client and exact package SHA-256. The deployment record
must match those settings and include its deployment ID and image digest. The expected runtime
is always the candidate source HEAD; an observation from the older 4e22c2f staging image cannot
certify a newer release. Generate once with any real recording URL and pending gates, copy
`readiness.candidate` into the private evidence receipt, then add the matching deployment and
actual test evidence. Gate statuses do not alter package bytes. Changing attachments, listing,
recording URL, OAuth configuration or bundled skills changes the package and invalidates the
old binding. Do not edit a receipt to turn an untested target into a passed one.

Generate the companion PDF with `python scripts/create-publication-pdf.py`; render and inspect
it before delivery. Public metadata refers to a real source, not a fictitious DOI. Source-access
failure must remain unresolved. See [fixtures](fixtures/README.md) and [the acceptance procedure](plus-acceptance.md).

## Authentication and new users

The current ChatGPT public client is `tpc_apwajPFcdV16frGxPbGt36`, allowed by staging's
`RAI_MCP_CLIENT_IDS`. Its issuer is `https://dev-sl3ottv5zspi3sap.us.auth0.com/`; it uses OAuth
Authorization Code with S256 PKCE and **no client secret**. DCR is not advertised. Use a
pre-registered client; do not reinterpret an OAuth client ID as an email/user allowlist.
Validated issuer/subject mappings are provisioned on first sign-in, including first sign-in
from ChatGPT. The website is not a prerequisite. Each tester uses their own identity and consent.
Provider access and actual second-account success still need live verification.

The Plus test completed custom installation, public-sample import, bounded assessment, a
supported citation proposal using an uploaded original paper, saved Accept/Unresolved decisions,
fresh-chat reopen and an actual accepted-only ZIP download. The original seven-file inventory
was preserved; only the accepted inline citation changed. Its first four XeLaTeX/BibTeX commands
passed without repair or package installation, and the resulting PDF was visually inspected.
The separate PDF input also produced a downloaded page-anchored recommendations report.
See [the final supplied-source receipt](plus-supported-export-20261204.json).

This was an AI-operated engineering test on the unchanged `4e22c2f` image. The first scholarly
lookup failed and remains in [the earlier checkpoint](plus-engineering-20261204.json); uploading
a paper does not establish that retrieval works. The exact-identifier repair in #194 and the
bounded title/version follow-up in this candidate still require deployed native acceptance.
This is not human semantic acceptance, a fresh RAi-identity isolation test, universal Plus
eligibility or public-directory installation.

The separate public Native **RAi Staging Codex** client is
`tpc_cVHe7oTMgoEaeu9BukuTFE`. Its single allowed callback was updated to Jad's pinned
`http://127.0.0.1:43117/callback`. It uses Authorization Code with PKCE and no client secret,
delegated `rai:read`/`rai:write`, and bounded rotating refresh tokens; client-credentials access
is disabled. Its ID was appended to staging without removing the ChatGPT ID, then the existing
4e22c2f image was redeployed unchanged as `90163a2d-ce58-4da8-9c8f-5df95b9133e4`.
Auth0 visibly acknowledged saving the pinned URL. Jad's actual Codex authorization remains a
separate pending test. The ChatGPT client was also updated, after owner confirmation, to accept
the same exact pinned callback while retaining both ChatGPT callbacks. Either registered client
can now pass the callback check; keep the selected client ID consistent in Codex configuration.
See [the exact callback repair and retry instructions](codex-oauth-20261204.md).

## Public pages and retention

The prepared host adds `/about`, `/get-started`, `/privacy`, `/terms` and `/support`. The owner
authorized public contact `jianysamara@gmail.com`. Policies default to clearly labelled drafts.
Confirm Railway backup retention and application/provider operational-log retention before
setting `RAI_PUBLICATION_BACKUP_RETENTION_DAYS`, `RAI_PUBLICATION_LOG_RETENTION_DAYS` and
`RAI_PUBLICATION_POLICY_APPROVED=true`; the values must describe actual settings, not desired ones.
Both intervals are required before approved-policy rendering. Identity-provider logs and backups
must be included in that review. Product logs do not establish provider retention.

The existing Auth0 Google connection now uses RAi's own Web OAuth client in the dedicated
`rai-signin-20261204` Google Cloud project. The owner entered its credentials in the correct
Auth0 tenant; a fresh Google sign-in completed Auth0's successful tester callback. The connection
and identity mapping were retained, and Google consent requested only name/photo and email.
This verifies basic provider sign-in, not a fresh ChatGPT/Codex flow or public Google brand
verification. The Google audience remains External/testing until its release requirements are
completed. No Drive/Gmail access was added, and credentials remain outside this repository.
Google's [basic sign-in exception](https://support.google.com/cloud/answer/15549945) permits
openid/profile/email-only requests from users outside the testing list. This is a documented
eligibility rule; successful fresh sign-in by the separate Plus tester remains a live check.

OpenAI's organization page now shows the owner's identity as approved, but the publication
uploader still rejects draft uploads as unverified. The owner authorized a private support report;
OpenAI confirmed escalation. No package has been submitted and no approval has been inferred
from identity verification. Additional billing or repeat identity verification is not a known fix.

The staging Railway workspace was checked live: Hobby plan, no volume backups or backup
schedules returned for the PostgreSQL instance. Railway documents seven days of Hobby log
visibility, but permits older logs to become available after a plan upgrade; visibility is not a
verified permanent deletion interval. Provider and identity-service retention still need complete
disclosures, so policy approval remains false. No backup schedule, paid plan or retention claim
was silently enabled. See [Railway logs](https://docs.railway.com/observability/logs).

OpenAI's domain token can be supplied as `RAI_APP_DOMAIN_CHALLENGE`. Only the explicitly
configured printable token is returned, as plain text at `/.well-known/openai-apps-challenge`.
Without it the route stays absent. Do not replace an existing plugin's token on the same host.
Review the prepared terms/privacy wording with the service owner before public publication.

## Submission handoff

1. Select the stable release origin and verified individual/organization in the OpenAI Platform.
2. Supply a dedicated reviewer account with sample data through the secure dashboard, never Git.
   It must work without an inaccessible personal Google login, OTP/MFA approval or private network.
3. Upload the plugin ZIP, scan the authenticated MCP tools and complete domain verification.
4. Execute the five positive and three negative cases with that reviewer identity, plus desktop
   and mobile checks. Attach a real walkthrough recording; follow [the recording script](recording.md).
5. Submit required attestations only with the owner's approval, address review findings, and
   publish after OpenAI approval. Afterwards verify normal directory installation on Plus too.

The portable MCP schema currently omits `extensions` on HTTP entries, while OpenAI's current
documentation explicitly requires the per-server `extensions.com.openai.auth` object. Validate
the portable fields and documented OpenAI overlay separately and retain the portal scan result;
do not report an unmodified portable-schema validation as a full pass.

Official requirements checked December 4, 2026:
[packaging](https://developers.openai.com/plugins/build/plugins),
[submission](https://developers.openai.com/plugins/deploy/submission),
[guidelines](https://developers.openai.com/plugins/plugin-guidelines).
