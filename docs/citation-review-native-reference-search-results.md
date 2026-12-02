# Native ChatGPT reference search: development diagnostic

December 2, 2026, `codex/uncited-draft-workflow`. **Native ChatGPT GPT-6.2 High
completed one request containing twelve reference-search questions. It recovered
10 of 13 annotated target works: 79.2% macro known-target Recall@5, with all
targets recovered for nine questions. All 37 returned source IDs, titles and
quoted spans matched the supplied corpus. This is an ordinary-only diagnostic;
no RAi-versus-native quality or token advantage is established.**
[Counts and capture hashes](evidence/citation-native-reference-search-development.json).

## Purpose and inputs

The user requested a practical native ChatGPT comparison in addition to Codex
subscription experiments. A synthetic ZIP/Unicode intake check passed before
the real request. The visible settings were explicitly GPT-6.2, High (3 of 4
power levels), Temporary chat and Unpersonalized. The exact served revision is
unavailable. This setting is not assumed equivalent to Codex Sol/xhigh.

The closed library contains all 64,183 title/abstract records from
[LitSearch](https://aclanthology.org/2024.emnlp-main.840/), dataset revision
`9573fb284a1026c998df47024b888a163f0f0e25`. Blank fields remain: 6,760 titles and
7,989 abstracts. Twelve development questions were selected before rankings or
model inference from separate connected components of the query/target graph.
Five are author-written ACL questions; three ACL and four non-ACL questions were
generated from inline citation contexts and manually checked by the dataset
authors. Four reserved questions and their targets remain closed. These are
twelve query units in one episode, not twelve fresh manuscript reviews or
independent product replications. Public benchmark/pretraining exposure is unknown.

The 20,910,230-byte ZIP supplies the complete metadata library and only the twelve
questions, without target IDs, ratings, original citation graphs or paper bodies.
The native reviewer may use its normal file/code analysis, build indexes, revise
queries, inspect additional candidates and reuse results. Browsing/connected
sources are excluded by the disclosed closed-library task policy. The competent
generic prompt preserves conditions and uncertainty, allows up to five works per
question and explicitly permits valid alternative references. It requests one
shared source record per work with a short literal quote and a fit/limitation
explanation. No RAi workflow or mandatory critique pass is supplied.

LitSearch attributes the corpus to S2ORC. Its
[database license](https://github.com/princeton-nlp/LitSearch/blob/main/DATA_LICENSE.md)
does not replace the underlying articles' terms. Raw source text, questions,
private transcripts and evaluator material are not included in this public report.

## First outcome and frozen scoring

The prompt, archive, visible settings, cutoff and scoring rules were frozen before
Send. The first request was submitted at 15:42:30.297 UTC. The first complete
publication was observed at 15:47:00.257 UTC, 269.96 seconds after Send; this is
observation timing rather than exact internal inference latency. The twenty-minute
cutoff was not reached. There was no follow-up, regeneration or substituted answer.

The first rendered code text and complete DOM snapshot were retained before
scoring. The transfer matched the browser-side UTF-16 lengths and FNV checks;
the disk artifacts have SHA-256 pins. This is capture of the first observed
publication, not access to raw server/model bytes. The complete snapshot was
exported losslessly as its prefix, a confirmed transformation of the code text,
and its suffix, then reconstructed and checked. The original answer is unchanged.

Scoring uses the original recommendation order and only its first five slots.
Duplicate IDs cannot inflate recall. Every planned question remains in the macro
denominator. Exact identity, title fidelity, literal quote provenance and known
target recovery are separate checks. Quote-grounded recall requires a nonempty
literal span in the indicated original field; formatting/length compliance is
reported separately. An independent scorer and a second calculation agree.
Eight synthetic scorer counterexamples passed.

| Outcome                                            | Native ordinary |
| -------------------------------------------------- | --------------: |
| User requests                                      |               1 |
| Questions issued / assessed                        |         12 / 12 |
| Annotated targets recovered                        |         10 / 13 |
| Macro known-target Recall@5                        |           79.2% |
| Macro quote-grounded known-target Recall@5         |           79.2% |
| Questions with every annotated target recovered    |          9 / 12 |
| Exact source identities / titles / quotes          |    37 / 37 each |
| Unknown, duplicate or over-limit recommendations   |               0 |
| Works exceeding the requested 15-word quote budget |               0 |
| Questions with explicit remaining uncertainty      |         11 / 12 |

Macro recovery is 100% on the five author-written questions, 83.3% on the three
ACL inline-derived questions, and 50% on the four non-ACL inline-derived questions.
These small groups are descriptive, not evidence of a population difference.
The static whole-question BM25 component separately scored 54.2% macro Recall@5
on these development inputs. That component is not the RAi-assisted reviewer and
its difference from the native outcome is not an RAi-versus-GPT comparison.

## What the three incomplete recoveries mean

Official positives are known target works, not exhaustive relevance judgments.
The 79.2% figure is not scientific accuracy or a 20.8% hallucination rate.
The unmasked qualitative audit found:

- The hallucination-dataset question omitted Q² but returned FRANK and other
  studies that annotate generated outputs for factuality evaluation. The question
  does not restrict the answer to dialogue. The missing target would add a
  relevant dialogue dataset; its absence does not establish an unusable answer.
- The online-community hate-speech question omitted a Twitter/elections corpus.
  Returned Reddit, Parler and Suomi24 studies directly address the broad request.
  The question contains no Twitter/elections condition that requires that target.
- The NMT question recovered one of two annotated targets and explicitly qualified
  its alternatives. The omitted source/target-contribution paper's abstract does
  not establish its exposure-bias/hallucination connection. Inspecting its body
  could test that connection; abstract silence establishes neither contradiction
  nor a retrieval error.

The original labels and recovery scores remain unchanged. This is qualitative
diagnosis, not expert adjudication, an exhaustive alternatives assessment or a
new relevance gold set. No clear scientific-quality failure is established by
these three recovery misses alone. Exact quotes prove provenance, not that every
explanation or full-paper implication is correct.

## Decision and measurement limits

Native ChatGPT is a credible practical baseline for subsequent quality tests.
Changing the model/interface is not itself an RAi contribution: assisted and
ordinary arms must use the same visible model, conditions, access and budgets.
The current run has no assisted arm. Temporary/Unpersonalized mode says plugins
are ignored; actual native RAi invocation remains unverified. The Codex connector,
hosted owned-review profile and experimental local retrieval are distinct.
A future manual relay must be labeled as such, rather than authenticated native MCP.

The webpage exposes no comparable input/output token counts, actual internal
HTTP/tool totals, served revision or dollar cost. Those fields remain unknown.
Twenty-one visible “Analyzed” statuses are an observed UI count, not verified
internal operations. No project-paid model API call was made. The library's 426
preparation HTTP requests, including redirects, and 34,243,427 captured response
bytes are reported separately from unknown native internal traffic. Upload time
is preparation and must be included if a later end-to-end time claim is made.

The earlier top-100 reranker proposal failed its predeclared component gate: only
two development query groups had a target outside BM25's first five but within
its first hundred, below the required three. No encoder weights/runtime were
installed and no real encoder inference occurred. Do not loosen that gate using
these native outcomes or retune these twelve questions and call them fresh.

Retain the lean review candidate and its separate Codex token evidence. Prioritize
a bounded selected-body/companion-evidence diagnostic where the actual research
condition is absent from metadata, followed by a frozen same-model comparison
only if that mechanism works. Broadly worded questions with many acceptable
answers cannot establish a quality edge merely by recovering a different
annotated reference. Fresh evaluation needs source-grounded obligations and
valid controls; the four reserved questions remain untouched.
