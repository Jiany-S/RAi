# Dataset attribution

The selected citation contexts, source passages and annotations are exact excerpts from
[SciCiteVal](https://huggingface.co/datasets/birdie0111/SciCiteVal), revision
`d0bcba167856c634237ee87afc564085ae3417b1`. Its pinned dataset card declares
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
SciCiteVal adapts [QASA](https://github.com/lgresearch/QASA), revision
`caaba4d959d3afb012853bc2526e16d619870397`; its MIT notice is retained in `QASA-LICENSE`.
`upstream-pins.json` identifies original URLs, byte counts and SHA-256 values.

Each evaluator gold file retains the original QASA paper/question ID, experiment and annotation
row provenance, title/arXiv ID where recorded, labels and exact context/passage hashes. The first
batch's titles are in its selection file. Contexts labelled Incorrect are controlled distortions;
Correct controls are adapted QASA answers. They are not verified naturally occurring errors in
published manuscripts. No selected context, passage or captured response has been edited.
Private chat URLs, account UI, browser snapshots, machine paths and unrelated work are omitted.
