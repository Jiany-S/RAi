---
name: get-started
description: Connect an installed RAi citation-review app, select a manuscript, and open the authenticated review panel.
---

Use the installed RAi native review connection. Do not ask for passwords, OAuth secrets,
tokens or another person's credentials. If authorization is missing, use the host's connection
flow and let the researcher sign in. Installing a skill is not proof of an authorized MCP connection.

Ask for the intended manuscript only when it is missing. Accept an ordinary manuscript PDF,
the original LaTeX project ZIP, or explicitly selected original source files. Do not ask the user
to download the repository or prepare technical JSON. Supporting PDFs are separate from the draft.

Open `rai_review_panel` and use its upload/file picker when native attachment transfer is unavailable.
Follow [the native review workflow](../review-native-citations/SKILL.md) and its actual tool schemas.
Read, assess and account for every issued unit within the requested scope; distinguish partial
coverage from review completion. Inspect actual source text before proposing a citation.

The researcher records decisions in the authenticated panel. Never call app-only decision tools
as the model or treat a proposal as acceptance. State that a decision is saved only after storage
acknowledges it. Reopen the saved review rather than silently creating another review.

Download the requested report or accepted-only source ZIP. Describe what was actually delivered,
coverage, unresolved concerns and source-access limits. Never claim PDF text was rewritten,
remote documents were edited, or a download succeeded without confirmation.
