# RD-03: leakage intake and observed public-page probe

November 4, 2026. [Issue #61](https://github.com/Jiany-S/RAi/issues/61).
Complements [RD-05 section 9](research-watch-evaluation-protocol.md); no frozen
dataset, label, protocol, model run or production feature changes.

## Current dependency and actual evidence

Fresh GitHub inspection found no posted RD-02 packet on #60 (zero comments),
no new RD-06 artifact on #64, and only Jiany's earlier contribution on #65.
All RD issues remain open/unassigned. Main is still `b39bd55`; #67 is draft at
`f66fddb` before this contribution, with passing validate/GitGuardian and no human
reviews. #58 and Jad's #68 remain unmerged. This establishes the visible GitHub
state, not whether teammates have unpublished work. No teammate work was replaced.

Without Amir's selected pairs, no complete RD-03 case audit or three-packet
acceptance can be claimed. A limited **negative-control probe** used the previously
exposed [LoRA v1](https://arxiv.org/abs/2106.09685v1) and
[v2](https://arxiv.org/abs/2106.09685v2) public abstract pages. This convenience pair
is excluded from untouched test use and from RD-02's outcome-independent yield.
The hypothetical hidden target is LoRA/low-rank adaptation, not a newly labelled
precursor or a claim that v2 first introduced the method.

| Channel actually checked     | Observed in both acquired pages                                                                            | Consequence                                                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title metadata               | Contains the method name and low-rank terminology.                                                         | Hiding only a method section leaves direct answer exposure.                                                                                           |
| Abstract                     | Contains the method name and rank-decomposition description.                                               | Hiding the title alone is insufficient. This is a string-level observation, not a model discovery result.                                             |
| Date metadata                | `citation_date` is June 17, 2021 for both; `citation_online_date` is June 17 for v1 and October 16 for v2. | Original-record date cannot be used as the date of v2's content. Even the online-date field is not independently verified announcement-time evidence. |
| Version-specific acquisition | Both requested version URLs resolved unchanged, HTTP 200; bytes and hashes recorded.                       | Snapshot identity is auditable. Public HTML wrappers can still change; hashes pin these acquired pages, not an immutable full manuscript.             |

Acquisition: two public HTML requests, serialized with 3.2 seconds between them,
at the UTC time in [the observation manifest](research/rd03-public-probe.json).
Raw HTML stays under ignored `.tools/rd03-public-probe/`; no abstract/full paper
text is redistributed. No PDF/source download, manuscript diff, redaction,
retrieval-index test, expert review, precursor label or paid model probe occurred.
Pretraining exposure and credible historical cutoff remain **unknown**.

Reproduce from the acquired snapshots:

```sh
python docs/research/rd03_metadata_probe.py .tools/rd03-public-probe docs/research/rd03-public-probe.json
```

The utility is offline and verifies bytes plus extracted observations. To reacquire,
save the two exact linked `/abs/<id>vN` pages as `<id>vN.html`, one request at a
time with at least three seconds between them under current arXiv policy. A new
HTML hash requires a new acquisition record; never overwrite the observation to
make verification pass. A changed wrapper alone is not a scientific revision.

## Required intake for Amir's first real packet

Supply one case directory outside Git with `intake.json`, `allowed/`, `sealed/`
and reviewer-only `audit/`. A source manifest must list relative artifact path,
SHA-256, exact source/version/aliases, rights, acquisition time and independently
supported public availability. Record submission/indexing/first-seen dates separately.

`intake.json` must include opaque case/family IDs, earlier/later versions, declared
question author, cutoff/basis/uncertainty, target method/contribution in sealed
storage only, allowed-source manifest hash, redaction-map hash, packet/index hash,
reviewer identities/qualifications/conflicts and decision/reason. Null means unknown;
never infer chronology or labels from an added citation. Do not encode the method
in filenames/case IDs. No raw private content or credentials in these artifacts.

| Gate, applied in order       | Required action and auditable result                                                                                                                                                                                                                                                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G0: chronology/rights        | Validate the exact method-bearing precursor version was publicly available strictly before cutoff. Same-day ambiguity/unknown content availability => historical claim ineligible.                                                                                                                       |
| G1: problem validity         | Question author first sees only earlier material; independent qualified reviewer checks that a real unresolved problem survives redaction. If removing the method also removes the task's scientific meaning, reject the hidden-section task.                                                            |
| G2: residual answer          | Inspect title, abstract, bibliography/citation text, equations, figures/captions, neighbors, results/conclusion, appendices, code, supplements and prompt. Record locator, observation and removal rationale per channel. Preserve legitimate earlier evidence without covertly spelling out the target. |
| G3: actual retrieval surface | Inspect indexed text/metadata, chunks, cached responses, mirrors, aliases and later versions. Run exact distinctive-phrase and near-duplicate searches against the mounted store; inspect every permitted tool response. A clean source folder is insufficient.                                          |
| G4: pretraining              | Record unknown exposure and later, only with separately authorized resources, closed-book recognition/masked-metadata sensitivity. Non-recognition does not establish no contamination.                                                                                                                  |
| G5: fairness/annotation      | Same source/history restrictions and caps for all arms. Two qualified independent technical annotations, disagreements/adjudication; no LLM novelty label or hidden-text match as truth.                                                                                                                 |

Each gate is `pass`, `fail`, `unknown` or `not_run`, with evidence path/hash/locator,
auditor/time and explanation. `not_run` is not pass. Overall decisions:
`reject_hidden_task`, `exclude_historical_claim`, `exploratory_only`, or
`candidate_for_independent_review`. None means leakage-free or scientific approval.
Keep all screened/excluded denominators. No unrestricted current web in historical
claims; removing retrieval documents cannot remove model pretraining knowledge.

**Next action:** Amir supplies one version pair with rights/date evidence and a
sealed target; Jiany executes G0/G2/G3, with Amir/independent reviewers checking
G1/G5. This probe only demonstrates two answer channels and a date-field trap;
the remaining channels and three real packet audits are still blocked. Request
Amir's packet choice/aliases and an independent reviewer before expanding the audit.
