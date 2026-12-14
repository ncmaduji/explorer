# Phase 5 investigation budgets

Recorded 2026-12-14. Model `gpt-6.1-terra`. Nest revision `f939ae87fc4eaf736017c7a7386d8dcc953f1447`. Earlier result folders were left in place.

## What is limited

One question budget is shared by classification and every investigation. Each investigation also has its own tool-call, model-request, and time limit. The defaults sit above the largest successful Lookup, Nest, and long-trace runs from Phases 3 and 4.

| Limit | Question | Inventory | Capability | Explanation | Classification |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tool calls | 400 | 180 | 80 | 120 | 0 |
| Model requests | 100 | 40 | 24 | 30 | 2 |
| Time | 10 min | 4 min | 3 min | 4 min | 1 min |
| Input tokens | 2,000,000 | — | — | — | — |
| Largest request | 120,000 | — | — | — | — |
| Estimated cost | $2 | — | — | — | — |
| Concurrent investigations | 4 | — | — | — | — |

`EXPLORER_BUDGET` is a JSON object merged onto these defaults. A separate repository-tool cap and a separate output-token cap were left out. Total tool calls already cover repository and registry calls, and input tokens plus estimated cost already cover output spend. No no-progress heuristic was added. A real investigation can issue many distinct searches before it finds useful evidence.

Tool calls and model requests are refused before they start. Those limits do not overshoot. Time is checked before the next operation. If a request is already in flight when the timer fires, that request is aborted and the stop is recorded as an overshoot. Input tokens, estimated cost, and request size are known only from the response, so the response that crosses one of those limits is kept and the next operation is refused. Aborting a request does not guarantee the provider will not bill it.

The counters are updated synchronously, so two investigations cannot both pass a shared tool or request check. A dependent explanation takes a concurrency slot only after its capability check has finished, so the slot cannot deadlock the check it is waiting for.

## How a stop is reported

Budget exhaustion is its own outcome. It is not a failed investigation, and it is not evidence that a capability is unsupported.

- An inventory keeps every feature that was already verified. Unverified candidates stay unverified. The answer says the inventory is incomplete.
- A capability check does not invent a supported or unsupported verdict.
- An explanation does not present claims from a rejected attempt.
- A budget-exhausted capability check does not skip its explanation. An unsupported verdict still does.

## Default budgets on the existing suites

Phase 5 used the defaults above. No investigation stopped for a budget. The largest question in these runs used 102 tool calls, 23 model requests, 321,454 input tokens, a 47,104-token request, $0.102, and 104 seconds. The inventory limit of 180 tool calls is the closest of the caps. It did not bind.

Lookup Phase 5 is 20 answered runs plus one classification failure. `compound-semantic` run 3 stopped after 2 seconds with `429 You have no credits remaining` before any investigation started. That is a billing error, not a budget stop. The raw file is `benchmark/results/2026-12-14-phase5/compound-semantic-run3.json`. Totals below count the 20 completed Lookup runs. Nest completed 15 of 15 before the credit error.

| | Lookup Phase 3 | Lookup Phase 5 | Nest Phase 3 | Nest Phase 5 |
| --- | ---: | ---: | ---: | ---: |
| Runs answered | 21/21 | 20/21 | 15/15 | 15/15 |
| Budget stops | — | 0 | — | 0 |
| Failed investigations | 0 | 0 | 0 | 0 |
| Tool calls | 792 | 738 | 447 | 454 |
| Model requests | 253 | 229 | 139 | 143 |
| Input tokens | 1.99M | 1.84M | 843k | 901k |
| Output tokens | 40.0k | 36.8k | 25.6k | 25.7k |
| Estimated cost | $0.841 | $0.771 | $0.425 | $0.429 |
| Wall time | 836 s | 775 s | 575 s | 558 s |

The Lookup drop is mostly the missing semantic run. In Phase 3 that question averaged about $0.098 and 69 seconds. Inventory cost went from $0.080 to $0.093 per run. Nest cost and token totals moved by a few percent. The defaults did not shorten the investigations.

Lookup verdicts on the completed runs matched Phase 3. Updating a note stayed supported. Updating or recovering a deleted note stayed unsupported, and the recovery explanation stayed skipped. Deleting a note stayed supported, with the explanation in 3 or 4 claims. Inventory verified 20, 17, and 17 features, against 16, 20, and 16 in Phase 3.

Nest verdicts matched the expected answers. GET stayed supported. Account recovery stayed unsupported. Constructor injection still cited `design:paramtypes`. All 18 HTTP decorators were verified on every run. Route registration completed in 10, 14, and 8 claims.

## Restrictive budgets

`benchmark/results/2026-12-14-phase5-restricted.json` records three Lookup questions with the limits lowered on purpose.

The inventory question was limited to 4 tool calls. It stopped during discovery, before any feature was recorded, and the answer says the inventory is incomplete. A deterministic test is what shows preservation: a feature that has already been read, recorded, and verified remains verified, its citation still passes, and the next tool call is refused.

The capability question was limited to 2 model requests. The answer says the investigation stopped before a conclusion and that this is not a finding the capability is unsupported. It does not say yes or no.

The compound question shared a question limit of 3 model requests. Classification and the capability check used that budget. The explanation was not skipped. Both parts say the question's model-request budget was exhausted, and the explanation does not present claims.

## What remains

A single in-flight request can cross the token, cost, or request-size limit, and aborting it does not guarantee the provider stops billing. The question time limit aborts that request. There is no automatic judgment that an investigation has stopped making progress. Four investigations can run at once, and further ones wait. Context is still append-only.
