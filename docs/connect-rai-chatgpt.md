# Connect RAi to your own ChatGPT account

Use RAi inside ChatGPT to upload a manuscript, inspect citation evidence, decide on proposed corrections, and download the result.

**No local installation, terminal commands, OpenAI API key, or OpenAI developer-organization membership is needed for this connection.** You create a personal connection to our hosted server. Your ChatGPT account must offer custom MCP connections, and a managed workspace must permit them.

Connection steps checked on **December 5, 2026**. The exact live test and its limits are recorded at the end.

For a shorter walkthrough with ready-to-upload manuscripts, start with the
[professor's quickstart](professor-quickstart.md) and [two one-page example ZIPs](../examples/README.md).

The [submission audit](submission-readiness-20261205.md) retained a connection-renewal failure
and an incomplete old-build full-paper review. The [live follow-up](evidence/professor-handoff-20261205.json)
records the approved renewal settings, a successful 18-minute idle check and a repaired native
201/201-paragraph run. These checks do not establish unattended professor readiness or support for every ChatGPT plan.

## 1. Open ChatGPT in a desktop browser

1. Go to [chatgpt.com](https://chatgpt.com/) and sign in to **your own ChatGPT account**.
2. If you have multiple workspaces, select the one in which you intend to use RAi.
3. Open **Plugins** in the left sidebar. You can also go directly to [chatgpt.com/plugins](https://chatgpt.com/plugins).
4. Select the **+ / Add** button, then **Add custom MCP server**.

In the current interface, you do **not** need to enable Developer Mode first. If you see the older interface instead, look under **Settings → Apps → Advanced settings → Developer Mode**, then **Create**. That older route was not repeated in the December 5 test.

**If Add custom MCP server is missing:** your account or workspace may not permit creating connections. For a university/Enterprise/Edu workspace, ask the administrator about **Create plugins with MCPs**. Business workspaces restrict creation to admins/owners. A personal account may expose a different set of features. A Free-account setup has not been verified; this guide does not promise that every plan supports it.

## 2. Enter these connection details

| Field          | Enter or select                                              |
| -------------- | ------------------------------------------------------------ |
| Name           | `RAi Citation Review`                                        |
| Description    | Optional; `Review manuscript citations with source evidence` |
| Connection     | **Server URL**                                               |
| Server URL     | `https://web-production-95553.up.railway.app/mcp`            |
| Authentication | **OAuth**                                                    |

Use the entire server URL, including `/mcp`. Leave **Tunnel** unselected. Do not use `localhost` or `127.0.0.1`.

## 3. Set the OAuth client

1. Select **Advanced OAuth settings**.
2. Wait for discovery to finish and the fields to become editable.
3. Use the following settings:

| Field                      | Enter or select                              |
| -------------------------- | -------------------------------------------- |
| Registration method        | **User-Defined OAuth Client**                |
| OAuth client ID            | `tpc_apwajPFcdV16frGxPbGt36`                 |
| OAuth client secret        | **Leave empty**                              |
| Token endpoint auth method | **none**                                     |
| Default scopes             | Keep **rai:read** and **rai:write** selected |
| Base scopes                | `openid` and `offline_access`, one per line  |

Paste these two lines into **Base scopes**:

```text
openid
offline_access
```

The client ID is a public application identifier shared by RAi users. It is **not** a password, personal API key, email address, or permission to access another researcher's work. Do not create your own OAuth application or request a client secret.

Discovery should populate these values. Keep them as discovered; use this table to check them:

| Discovered field                         | Expected value                                          |
| ---------------------------------------- | ------------------------------------------------------- |
| Auth URL                                 | `https://dev-sl3ottv5zspi3sap.us.auth0.com/authorize`   |
| Token URL                                | `https://dev-sl3ottv5zspi3sap.us.auth0.com/oauth/token` |
| Authorization server base                | `https://dev-sl3ottv5zspi3sap.us.auth0.com/`            |
| Resource                                 | `https://web-production-95553.up.railway.app/mcp`       |
| Callback URL in the tested web interface | `https://chatgpt.com/connector_platform_oauth_redirect` |

Leave **Registration URL** empty. RAi does not advertise Dynamic Client Registration or CIMD for this client. Keep discovered OpenID settings enabled. If discovery fails or the callback differs, do not invent replacement values; see Troubleshooting below.

## 4. Create the connection and sign in

1. Review the custom-server warning. If you trust RAi, select **I understand and want to continue**.
2. Select **Create as a plugin**. Allow the discovery/creation operation to finish.
3. If shown, select **Continue to RAi Citation Review**.
4. Complete the RAi sign-in screen using **your own account** and its offered sign-in method. If a familiar Google sign-in option is offered, choose the account you want to use for RAi. A cached RAi session may return automatically without showing a login page.
5. Review the consent prompt, if shown, and return to ChatGPT.

The ChatGPT login and the RAi login are separate. Use the same RAi sign-in method/account when reopening your saved work. A colleague's project or review cannot be resumed by signing in as yourself.

First-time RAi identities are provisioned by the service after validated sign-in; visiting the website or creating a manuscript project in advance is not a prerequisite. A brand-new person's first sign-up was **not** independently exercised in the December 5 test, so provider/account-specific sign-up restrictions remain possible.

## 5. Confirm the connection before uploading a paper

1. Open the newly created plugin and select **Try in chat**, or start a new chat, type **@**, and select **RAi Citation Review** from the menu.
2. Send this message with the plugin selected:

```text
Check my RAi connection using rai_profile, then open the empty RAi upload/review panel. Do not create a manuscript project or review documents yet.
```

3. Complete a sign-in/connection prompt if ChatGPT requests one.
4. Confirm that the actual **Citation review** panel opens **inside ChatGPT** and shows **Start with your manuscript** and **Upload manuscript**.

A chat reply saying that the panel opened is not enough: look for the panel itself. The setup check does not require you to copy a profile ID, project ID, or technical handle.

## 6. Start your first review

1. In the panel, select **Upload manuscript** and choose your manuscript. A LaTeX project ZIP is the simplest route for editable citation additions. A PDF produces a review report, not a rewritten PDF.
2. Alternatively, attach the file directly in the ChatGPT composer. If that handoff fails, use **Upload manuscript** in the panel with the original file. A failed transfer is not a successful import.
3. Wait for the import to finish. Resolve any explicit missing-file or extraction issue before assuming the full manuscript is available.
4. Select/mention RAi again if needed and send:

```text
Use RAi to review the entire uploaded manuscript for missing citations and whether existing citations support their claims. Use the available source evidence, keep unsupported or inaccessible claims unresolved, complete all available prepared text, and open the RAi review panel for my decisions. Do not accept corrections for me.
```

5. Check the panel's coverage and limitations. **Incomplete** means there is still review work or unavailable scope; a fluent chat answer does not override that status.
6. For each finding, inspect the manuscript passage, source evidence, reason, and proposed edit. Choose **Accept change**, **Reject change** (or **Dismiss**), or **Needs follow-up** as appropriate. A permission prompt to call a tool is separate from accepting a manuscript edit.
7. Wait for each decision to save, then use the download controls in the panel. LaTeX exports contain accepted edits; PDF mode provides an HTML recommendations report and preserves the original PDF.

The current selected-file intake is bounded to **10 MiB total** and up to **32 files**. Scanned PDFs, missing LaTeX dependencies, or inaccessible evidence can leave explicit limitations. Abstract evidence does not imply full-paper verification.

For a GitHub manuscript, the intake panel also has **GitHub manuscript repository URL → Open repository**. Public import is the first route. Private access depends on your own connected GitHub permissions; if that handoff is unavailable, upload the original source ZIP. GitHub access is not required for the ZIP/PDF route.

## 7. Reopen saved work

1. Use the same ChatGPT plugin connection and RAi sign-in identity.
2. Open RAi's panel and select **Resume a saved review**.
3. Choose the relevant manuscript/review and check its saved decisions and coverage.

If ChatGPT needs another tool action in a follow-up, select/mention RAi again. Do not paste someone else's private review URL or technical handle as a substitute for selecting your own saved work.

## Troubleshooting

| What you see                                                  | What to do                                                                                                                                                                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No **Add custom MCP server** option                           | Check the selected account/workspace and custom-MCP permissions. Ask the workspace administrator if managed. This cannot be fixed by changing RAi's client ID.                                                                  |
| DCR unavailable / registration fails                          | Select **User-Defined OAuth Client** and use the public client ID above. Do not select DCR or CIMD.                                                                                                                             |
| A client secret is requested                                  | Confirm **OAuth**, the public client ID, and token authentication **none**. The researcher does not need a secret.                                                                                                              |
| OAuth discovery fails                                         | Recheck the full server URL. Wait and retry discovery once. If still failing, send the error wording to the project team; do not disable authentication or certificate checks.                                                  |
| `UNAUTHORIZED`, requires reauthentication, or expired sign-in | Open the plugin's **Settings**, select its RAi connection, and use **Reconnect/Connect** as offered. Sign in as the same RAi identity, then repeat the connection-check message.                                                |
| Reopen fails or your saved work is missing                    | Check which RAi identity is connected. Reconnect to the account that created the review. If it still fails, preserve the error and contact the project team rather than repeatedly importing the paper.                         |
| Tool list is stale or the panel cannot be found               | Open the custom plugin's settings/app details and use its available refresh-tools/update control, then start a new chat and select the plugin. Controls differ between the current Plugins interface and older Apps interfaces. |
| Attachment transfer fails or `UPLOAD_TIMEOUT`                 | Use the panel's **Upload manuscript** with the original file. Check the 10 MiB limit. If it fails again, retain the error; a chat-only review is not saved RAi work.                                                            |
| No downloadable output or host download is declined           | Use the explicit **Direct download** option if offered. Check browser downloads/pop-up restrictions. A download is complete only when the file is saved.                                                                        |
| A draft imports only partially                                | Read the displayed missing-file/page/text limitations. Supply the original source ZIP or a searchable PDF where appropriate; do not assume all pages were reviewed.                                                             |

If the problem remains, share the step number and the displayed error with the project team. Do not send passwords, access tokens, authorization codes, or private manuscript content merely to diagnose setup.

## What was actually tested

**December 5 live follow-up:** the approved public ChatGPT client's refresh-token policy is
24 hours idle, 7 days maximum and a 5-second overlap, with rotation enabled. Values persisted
after reloading the identity-provider settings. A normal same-account reconnect recovered the
existing connection; the same authenticated identity succeeded again after 18 minutes 26 seconds
without connection calls, exceeding the previous 15-minute idle limit. This is not seven days of
observed use. Existing expired connections need reconnecting once. On the deployed `dc24a9b`
candidate, an unchanged original technical ZIP reached 201/201 assessed paragraphs and zero
unchecked evidence questions in one native turn. Five findings had reviewed evidence and seven
explicitly unavailable evidence; the embedded review opened and an AI-operated Dismiss saved
and survived Refresh. No source correction was available in this run. Full independent professor
acceptance remains open. See the [sanitized receipt](evidence/professor-handoff-20261205.json).

**December 5, 2026 — live custom-connection test:** created a separate personal custom plugin from the current Plugins page on an observed **Pro** account; configured the public OAuth client with an empty secret and token method `none`; kept discovered read/write default scopes and requested `openid`/`offline_access`; completed the normal cached-session authorization; observed **35 discovered tools**; successfully called `rai_profile` through the new connection; and visibly opened the embedded upload panel. No manuscript project or researcher decision was created in this setup check. The tested plugin was named **RAi Setup Check** to distinguish it from existing connections; the guide uses the clearer reader-facing name **RAi Citation Review**.

The live `/health` and `/ready` checks returned 200. OAuth resource metadata and the identity provider's discovery document were reachable. An anonymous `rai_profile` call returned 401, while the newly authenticated connection succeeded. No certificate/authentication checks were bypassed. The live deployment's source commit was not independently attested by this setup test.

**Earlier evidence:** the December 4 Plus-account test covered custom installation, a supplied-source review, saved decisions, fresh-chat reopening, accepted-only LaTeX export and PDF-report download on an older deployed build. The December 5 calibration rehearsal separately covered manuscript review, two supported additions, an unresolved unsupported claim, saved decisions and compilation of the downloaded accepted-only ZIP. These are previous engineering checks, not a new end-to-end run of every step above on every account.

**Not established:** universal plan/workspace eligibility; Free-account support; a brand-new independent RAi user's first sign-up; mobile setup; every GitHub/private-repository configuration; public-directory availability; or unsupervised human acceptance. Workspace restrictions cannot be removed by these instructions.

## References

- [OpenAI: connecting custom MCP servers](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
- [OpenAI: connect and test your plugin](https://developers.openai.com/plugins/deploy/connect-chatgpt)
- [OpenAI: workspace plugin controls](https://learn.chatgpt.com/docs/enterprise/apps-and-connectors)
- [RAi's public MCP client configuration](../plugins/rai-citation-review/mcp.json)
- [Sanitized December 5 setup receipt](evidence/mcp-setup-20261205.json)
- [December 4 Plus workflow receipt](publication/plus-supported-export-20261204.json)
