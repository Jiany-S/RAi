# Try RAi inside ChatGPT

RAi helps you review manuscript citations, inspect the source evidence and choose which proposed changes to keep. You do everything in ChatGPT. You do not need a local installation, terminal, OpenAI API key or developer-organization account.

Your ChatGPT account/workspace must allow **custom MCP connections**. An [AI-operated Pro-account setup check](evidence/mcp-setup-20261205.json) used the route below on December 5, 2026. Its receipt leaves the deployed revision unverified. The [earlier Plus-account check](publication/plus-supported-export-20261204.json) ran on deployed `4e22c2f`. Free accounts and university workspace restrictions have not been independently verified.

## 1. Download a small example

Start with **[Download the first example ZIP](https://raw.githubusercontent.com/Jiany-S/RAi/b60e825f6c2332734cf501148a71c7dee00b864b/examples/manuscripts/Calibrating_Confidence_in_Neural_Classifiers.zip)** — _Calibrating Confidence in Neural Classifiers_. Keep the file as a ZIP; **do not extract it**. It is one page, six paragraphs and less than 2 KB.

This is a short teaching manuscript written for this exercise. It cites the real ICML paper [On Calibration of Modern Neural Networks](https://proceedings.mlr.press/v70/guo17a.html). It has two statements that need citations and one deliberately overbroad claim that the source does not support. The expected outcome and testing limits are explained in [the examples guide](../examples/README.md).

You can also download **[the comparison ZIP with the two citations already added](https://raw.githubusercontent.com/Jiany-S/RAi/b60e825f6c2332734cf501148a71c7dee00b864b/examples/manuscripts/Calibrating_Confidence_in_Neural_Classifiers_With_Citations.zip)**. It is one page and less than 3 KB: an actual RAi export reproduced byte-for-byte on deployed `dc24a9b`. The overbroad claim remains, so this version is not a completely corrected paper.

## 2. Connect RAi once

**If RAi Citation Review is already connected, skip to step 3.**

1. Sign in to [ChatGPT](https://chatgpt.com/) in a desktop browser using your own account.
2. Open **Plugins** in the sidebar → **+ / Add** → **Add custom MCP server**.
3. Enter these values:

   | Field          | Value                                             |
   | -------------- | ------------------------------------------------- |
   | Name           | `RAi Citation Review`                             |
   | Connection     | **Server URL**                                    |
   | Server URL     | `https://web-production-95553.up.railway.app/mcp` |
   | Authentication | **OAuth**                                         |

4. Open **Advanced OAuth settings**, wait for discovery, then enter:

   | Field                      | Value                                        |
   | -------------------------- | -------------------------------------------- |
   | Registration method        | **User-Defined OAuth Client**                |
   | OAuth client ID            | `tpc_apwajPFcdV16frGxPbGt36`                 |
   | OAuth client secret        | **Leave empty**                              |
   | Token endpoint auth method | **none**                                     |
   | Default scopes             | Keep **rai:read** and **rai:write** selected |
   | Base scopes                | Paste the two lines below                    |

   ```text
   openid
   offline_access
   ```

   Keep the other discovered settings. The client ID is public; it is not a password or API key.

5. Read the custom-server notice. If you trust RAi, select **I understand and want to continue**, then **Create as a plugin**.
6. Select **Continue to RAi Citation Review** if shown. Sign in to RAi using your own account and an offered sign-in method. A cached sign-in may return automatically.

Use the same RAi account/sign-in method whenever you reopen your work. Your ChatGPT account and RAi account are separate. You do not need to visit RAi's website first.

If **Add custom MCP server** is missing, check the selected workspace or ask its administrator to allow custom MCP creation. Do not change the connection values to work around a workspace restriction. For the older ChatGPT interface and detailed field checks, see [the full connection guide](connect-rai-chatgpt.md).

## 3. Upload the ZIP and start the review

1. Start a **new chat**.
2. Type **@RAi** and choose **RAi Citation Review** from the menu. Check that its name appears in the composer.
3. Select the attachment **+** → **Add photos & files**, and choose the downloaded ZIP. Wait for the attachment to finish uploading.
4. Send this message with RAi still selected:

   ```text
   Use RAi to review the entire uploaded manuscript for missing citations and whether existing citations support their claims. Check the available source evidence, keep inaccessible or unsupported evidence explicitly unresolved, complete all available prepared text, and open the review interface for my decisions. Do not accept changes for me.
   ```

5. If ChatGPT requests permission to use an RAi tool for this review, inspect and approve that action. A tool permission does not accept a manuscript correction.
6. Let the review run. Saved progress messages are checkpoints. Wait for the **Citation review** window and check its coverage: **Incomplete** still means work or unavailable scope remains. A chat reply alone is not the saved review.

If ChatGPT cannot transfer the attachment, ask **“Open the RAi upload panel”**, then choose **Upload manuscript** inside the window and select the same original ZIP. Do not assume the import succeeded merely because the chat can read the file.

## 4. Inspect each finding and choose

In the review window, read the manuscript passage, the proposed change, the reason and the source evidence. Open the source link to inspect the reference yourself. A source may be an abstract, selected full-text passages or uploaded PDF pages; read the displayed scope and limitations.

- **Accept change** keeps an available, supported correction for export.
- **Reject change** declines that correction; a finding without an available correction may show **Dismiss**.
- **Needs follow-up** leaves the question unresolved when you need more evidence or prefer to decide later.

Wait for the decision to save before moving on. Only accepted changes enter the edited LaTeX export. An unsupported finding may have no acceptable edit and cannot be accepted. Reaching full paragraph coverage does not mean every claim was verified or every finding resolved.

For the first example, look for evidence-backed additions for the calibration-factors statement and the definition of temperature scaling. The universal error-detection guarantee should remain unsupported. Preserve the valid existing citation and the clearly labeled toy observations. Model judgments and public source availability can vary; check your actual evidence rather than accepting a finding count as proof.

## 5. Download and reopen

1. Use the review window's download controls after your decisions save. If a file is prepared first, select **Download prepared file**. Use **Direct download** if offered when host delivery is unavailable.
2. Save the accepted LaTeX changes ZIP and the review report/guidance you need. An exported ZIP can contain only changed source files: apply those files over a copy of your original project, keeping the other original files.
3. To return later, select RAi in a chat, ask **“Open my saved RAi reviews”**, then choose **Resume a saved review** and the appropriate manuscript/review. Use the same RAi account. Check that your saved decisions are present.

## Use your own manuscript next

| Input                       | What to expect                                                                                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LaTeX project ZIP           | Best first route for citation edits. Include the manuscript, bibliography and required source files. Keep the original ZIP.                                                                    |
| PDF                         | Searchable text/page review and downloadable recommendations. RAi does not rewrite the PDF. Scans, locked files and extraction limits can leave unavailable text.                              |
| Selected LaTeX/source files | Up to 32 files and 10 MiB total. Missing dependencies are reported.                                                                                                                            |
| GitHub repository           | Use **GitHub manuscript repository URL → Open repository** in the intake window. Private access depends on your own GitHub permissions; upload the original ZIP if that access is unavailable. |

Uploads are limited to **10 MiB total**. LaTeX extraction reads literal source; it does not compile the manuscript or prove that every repository dependency was imported. Evidence that RAi cannot access must remain explicitly unavailable/unresolved.

## If something goes wrong

| Message or symptom                          | Next step                                                                                                                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sign-in expired / requires reauthentication | Open the plugin's settings and use **Reconnect/Connect**. Sign in as the same RAi account, then reopen the saved review.                                     |
| Upload transfer fails / `UPLOAD_TIMEOUT`    | Use **Upload manuscript** inside RAi with the original file and check the 10 MiB limit. If it still fails, preserve the error and contact the team.          |
| Review says **Incomplete**                  | Read its remaining-text/evidence status. Ask RAi to resume the same saved review; avoid importing another copy. Completion is not guaranteed by this prompt. |
| Saved review is missing / reopen fails      | Verify the connected RAi identity. Do not paste another person's private review link.                                                                        |
| No download appears                         | Use the available prepared/direct download option and check browser downloads. A file is delivered only when it is actually saved.                           |

If you need help, send the team the step number and displayed error. Do not send passwords, tokens or private manuscript text just to diagnose setup.

With the approved sign-in settings, access under the same RAi identity was verified after 18 minutes 26 seconds idle. If your connection was already expired, reconnect once using the same RAi account. You may still need to sign in again later; the exact settings and test limits are in the receipt below.

The [handoff evidence](evidence/professor-handoff-20261205.json) records the exact tested deployment and remaining acceptance limits. The checks are AI-operated engineering tests, not a professor's independent acceptance.

**AI-operated small-example check on deployed `dc24a9b`:** using the exact first ZIP and prompt above, ChatGPT assessed 6/6 paragraphs and all four recorded evidence questions in one turn. The operator accepted two citation additions through the review window. Acceptance of the unsupported guarantee was blocked, and the valid existing citation was preserved. Undo, saved reopening after a browser reload and the actual ZIP download passed. The downloaded ZIP is byte-identical to the included comparison version; both archives compiled unchanged. See [the example test receipt](evidence/professor-examples-20261205.json).
