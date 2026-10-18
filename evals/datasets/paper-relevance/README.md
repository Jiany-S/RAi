# Paper relevance dataset (Radar)

Versioned manifest for the Research Radar relevance task. See [manifest.json](manifest.json).

- **Development split:** `evals/fixtures/radar-relevance-synthetic.json` holds ten invented OpenAlex-shaped
  works with graded labels (0 to 3) for the synthetic profile in `evals/fixtures/project-profile.json`.
  The labels were written by the code author. They are not expert judgments, and the corpus is tiny, so
  the split only checks ranking and metric plumbing (`pnpm eval:radar`).
- **Held-out split:** not collected. There are no held-out labels and no results. Do not report quality
  numbers for Radar until a held-out set with consented, expert-labelled data exists.
- **Integrity:** each fixture's SHA-256 is recorded in the manifest and checked by
  `tests/unit/radar-dataset-manifest.test.ts`. Hashes are over the file content with CRLF normalized to
  LF. Changing a fixture requires updating the hash and bumping the manifest `version`.
