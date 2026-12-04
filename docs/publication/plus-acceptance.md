# Fresh Plus-account acceptance

Use ChatGPT's **Add account** switcher or a separate browser profile to preserve the existing
Pro testing session. A second tab alone does not isolate sign-in. Do not sign out of the existing
account. Confirm the active account's plan says **Plus**, not Pro or a Business/Edu workspace. Keep account screenshots,
email/subject IDs, conversation links and OAuth data private.

The existing development-account tests are not this check. The following must actually happen:

1. Record the deployed source commit, deployment/image receipt and candidate package hash.
2. On the fresh Plus account, record whether Plugins → Add custom MCP server exists. Older
   interfaces may expose Apps → Developer Mode → Create. Record the interface actually observed.
   If installation is unavailable, retain that failure; do not count a CLI/API test instead.
3. Add `https://web-production-95553.up.railway.app/mcp` with OAuth and the pre-registered public
   ChatGPT client. Sign in as a separate RAi identity and consent. The first project list must not
   reveal the original tester's private work. Do not reuse their cookies/tokens or project IDs.
4. In a new conversation, select RAi and upload the generated small manuscript ZIP. Ask for the
   actual review panel and complete bounded review using the real source in the fixture README.
   Preserve transfer, login, source and save failures; do not quietly reset or replace an attempt.
5. Inspect the supported proposal. The researcher accepts it in the panel and leaves the
   unsupported universal claim unresolved. Record the save acknowledgment and exact coverage.
6. Open a new conversation, reopen the same saved review and verify the decisions persist.
7. Download the actual corrected project and report. Hash and unzip the download; compare file
   paths and bytes with the fixture. Only accepted changes may differ. Record the first four
   LaTeX/BibTeX commands and their exit codes without repairs, installations or shell escape.
8. Repeat the PDF/recommendations path and verify that its original PDF hash remains unchanged.
9. Revoke the new connection and verify access refuses until a fresh authorization, without
   affecting the existing Pro connection. Do not delete a real user's data as a test.

Record actor as human or AI-operated accurately. Separate engineering completion from semantic
researcher acceptance. Keep a private receipt based on `release-evidence.example.json`, including
the Plus-plan observation, installation route, actual output hashes and source/deployment pins.
Publish only a sanitized outcome with failures and limits. Passing a developer install does not
establish an approved-directory install. After publication, repeat with route `public-directory`.
