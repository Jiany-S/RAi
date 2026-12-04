# Public installation fixture

These files are original, deliberately flawed test material. They are not a research result,
semantic acceptance measurement or evidence that RAi outperforms another reviewer.

The architecture claim is a paraphrase to check against the real
[Attention Is All You Need, version 7](https://arxiv.org/abs/1706.03762v7).
The bibliography contains genuine metadata, without an invented DOI. The universal bias claim
is deliberately unsupported. If evidence cannot be inspected, keep it unresolved; never substitute
a scripted verdict or fabricated source. No third-party paper PDF is redistributed in this package.

`pnpm publication:prepare` creates a deterministic manuscript ZIP and a file/hash manifest.
`python scripts/create-publication-pdf.py` creates the matching one-page PDF under `output/pdf/`.
The PDF must be rendered and visually checked before delivery. The original TeX should compile
with ordinary LaTeX/BibTeX. Compare the actual accepted export against the original bytes.

## Public reviewer downloads

The sample files are available without a GitHub sign-in in the separate
[public samples repository](https://github.com/Jiany-S/rai-public-samples/tree/b3da478625383effa8ca8b9f8c634cdb5a23b973).
Only original synthetic samples and their MIT license are public; the private application
repository and its history were not published. Review cases use immutable attachment URLs:

- [LaTeX manuscript ZIP](https://raw.githubusercontent.com/Jiany-S/rai-public-samples/b3da478625383effa8ca8b9f8c634cdb5a23b973/manuscript.zip), SHA-256 `83852634532a400d4249496e4d06d9b70327f7f7ce4d092395410e56a0b6f350`.
- [One-page manuscript PDF](https://raw.githubusercontent.com/Jiany-S/rai-public-samples/b3da478625383effa8ca8b9f8c634cdb5a23b973/rai-installation-sample.pdf), SHA-256 `c8fe3d81df55e2da4533f6da2a2fd82693b563410d8f8385fe48ab3a2c0acbbb`.

Anonymous GETs returned 200 and matched local bytes on December 4, 2026. The PDF was rendered
and visually checked. This verifies fixture accessibility, not a completed review.
