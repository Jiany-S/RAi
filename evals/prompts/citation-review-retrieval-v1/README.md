# Retrieval-study instruction assembly

These prospective instructions follow the frozen selection/method, not model outcomes.
Final input/tool/UI-setting hashes must be frozen before any measured response.
The operator also follows `docs/citation-review-retrieval-run-amendments.md`: the sweep aim
is responses 1–7, and support-label meanings are shared across all arms. The method and
amendment are evaluator documents, not reviewer input; pin them separately from the delivered
instruction assembly. No target-construction documents or labels are delivered to the model.

- A: common.md, then raw-generic.md, then the selected controlled draft, neutral inventory and
  exact frozen source files through the ordinary file interface.
- B: common.md, then mcp-generic.md, then the actual relay bootstrap/catalog/action schema.
- C: the entire B instruction/interface, then mcp-rai.md, then the literal packaged entry skill,
  citation policy, default tool reference and source-review policy, then the same bootstrap.

For C, the four files are under plugins/rai-citation-review/skills/review-citations: SKILL.md,
references/policy.md, references/tools.md and references/source-review.md. They are included
instruction text, not model-authorized filesystem paths. Loading optional instructions does
not create a capability absent from the actual catalog.

Pin raw source-file hashes and the complete assembled instruction hash. Instruction line
endings may be prospectively canonicalized to LF with that rule recorded; never normalize
manuscript/source strings or silently omit a policy/code block. Use the same non-instruction
bootstrap data, tools, corpus, template, settings and limits for B/C. Record their intentional
instruction difference, not a claim that their entire input hashes should be equal.

The operator forwards literal model requests/results, without choosing queries, claims,
sources or judgments. Retain the first response before parsing. An invalid response produces
the frozen static relay error, not a custom repair prompt. No source or gold is added after
the freeze. Final model prose is evaluated separately from backend proposal acceptance.

UI delivery remains gated by the synthetic TeX/Unicode/fence round trip in the study method.
An inaccessible browser is an execution blocker, not a new model result. A relay test or an
offline replay does not satisfy that gate. The default local relay deadline is 20 minutes;
this study explicitly selects deadline-ms 3600000 and citation-command cite for B/C, with
the same 60-minute ceiling and generic citation template supplied to A.
