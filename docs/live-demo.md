# Live research demo

A six-minute demonstration in which a real research question gets real, cited paper
recommendations, with every claim traceable and a person deciding what is kept.

## What is real and what is not

| Real                                                                                                 | Fictional or simulated                                                       |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Papers: retrieved live from OpenAlex when you press Run Research Radar                               | The signed-in user (synthetic Alice), her project and its documents          |
| Ranking: the deterministic `radar-keyword@1` keyword baseline                                        | Connections (simulated Drive), Academic Inbox and Collaborator Scout results |
| The evaluation figures on the Evaluation page (copied from [scifact-results.md](scifact-results.md)) | Nothing is saved after the server stops, and nothing is sent anywhere        |

Only keywords and methods leave the machine, as a read-only public search. Project aims and
context are never part of the query (see [radar.md](radar.md)). No model, API key or account is
used, so a run costs no tokens.

## Run it

```sh
pnpm build
pnpm demo:workspace:live
```

Open `http://127.0.0.1:4317/workspace` and choose **Use synthetic Alice**. A banner states that
papers are real and everything else is fictional. Alice's project is "RAG faithfulness study"
(Bob keeps the microscopy project, which shows that users cannot see each other's work).

Every successful live run is recorded in `.tools/live-radar-cache.json`. If a later search fails,
the page shows that recorded result and labels it **Recorded live evidence** with the time it was
recorded. It is never presented as live. Without a recording, a failed search shows an error.

## Six-minute script

1. **The problem (30 s).** Researchers cannot keep up with papers, and tools that summarize
   without sources cannot be trusted.
2. **The project (45 s).** Open the project. Point to the aims, methods and keywords, each with a
   recorded source.
3. **Run Research Radar (60 s).** Press the button. Five real papers appear in about two seconds.
4. **Open one result (60 s).** Read why it was suggested (the matching keywords and where they
   matched), the evidence references and the link to the paper on OpenAlex.
5. **Review (45 s).** Show Review suggested facts: nothing becomes project memory until a person
   presses Accept fact. Nothing in RAi can send email.
6. **Evaluation (60 s).** Open Evaluation. Report the numbers and then the limits: eight claims per
   split, no tuning after validation, and a tie on validation.
7. **What is real (30 s).** Repeat the table above.

## Before presenting

- Run the demo on the presenting machine and network at least twice.
- Check the first result list is sensible. If an on-topic paper is missing, adjust the keywords in
  `src/workspace/fixture.ts` (the live profile) and rebuild. Radar is a keyword baseline, so the
  wording of the keywords changes the ranking.
- Keep `.tools/live-radar-cache.json` from a good run as the fallback.

## Tests

The live search itself is covered by `tests/unit/workspace-live-radar.test.ts` with a fake
provider, and the page by `tests/browser/live-demo.spec.ts`. Neither presses Run Research Radar
against the network.
