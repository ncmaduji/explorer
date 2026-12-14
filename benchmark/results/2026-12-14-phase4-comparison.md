# Phase 4 context comparison

Recorded 2026-12-14. Model `gpt-6.1-terra`. Phase 3 results were not overwritten. The model-facing conversation was not compacted or shortened.

## How a conversation is built

Each investigation starts with the question as one user message. Instructions and tool schemas are sent on every request as a stable prefix. Each model turn appends that turn's tool calls and the tool results. Nothing is removed. `linesRead` is still filled only from successful `read_file` results in that investigation. Search text, directory listings, and retained source files are not citations.

Prompt caching follows that prefix. A later request reuses the earlier messages as cached input and writes only the new suffix into the cache.

## What Phase 3 already spent

Across the saved Phase 3 runs, the largest single request was 39,142 input tokens on Lookup and 24,795 on Nest. Both are far below the 272,000-token long-context threshold.

| | Lookup, 21 runs | Nest, 15 runs |
| --- | ---: | ---: |
| Cumulative input | 1.99M | 843k |
| Cached input | 1.53M (77%) | 627k (74%) |
| Cache writes | 412k | 197k |
| Uncached input | 49k | 19k |
| Output | 40k | 26k |
| Estimated cost | $0.841 | $0.425 |
| Largest request | 39,142 | 24,795 |

Cache writes are the expensive input. At the standard rates, Lookup's 412k cache-write tokens cost about $0.52, its 40k output tokens about $0.20, and its 1.53M cached tokens about $0.08. Reading the cached prefix is cheap. Rewriting that prefix would turn those cache hits into new cache writes.

Source text reconstructed from the saved read ranges is about 9k tokens per Lookup inventory run and about 10k tokens per Nest routing run. Those lines are the evidence the answers cite. Duplicate line ranges were under 2% of lines sent. Search pages and directory listings are smaller than the reads. The final request grows because every earlier tool result is still attached, not because the same lines are pasted again.

## Lookup inventory counts

Phase 3 verified 16, 20, and 16 features, against 18, 23, and 20 in Phase 2. The missing count is narrower registration, not a missing product area. Every Phase 3 run still verified creating, browsing, editing, and deleting notes, searching, asking the AI, streaming, deletion confirmation, and chat history. Phase 2 more often split secondary behaviors into their own features: retrying a failed load, labeling AI sources, paging snippets, and auto-titling. Phase 3 run 2 still verified retry and the notes API. Phase 3 run 3 still verified evidence labels. One Phase 2 run left "restore saved AI history" unverified. The semantic question stayed on the same capabilities, with 9, 7, and 9 verified features against 9, 10, and 8. That spread was already present before this phase. It is not a context-window failure at a 39k-token request.

## Longer Nest investigation

One broader question, not part of the saved suites, was run against the same Nest revision: trace startup, module and provider registration, constructor injection, and route binding. The classifier split it into four explanations. All four completed on the first attempt, with 13, 15, 16, and 13 cited claims. Raw result: `benchmark/results/2026-12-14-phase4-long.json`.

| | Four explanations together |
| --- | ---: |
| Requests | 41 |
| Cumulative input | 474k |
| Cached input | 370k |
| Cache writes | 100k |
| Uncached input | 4.0k |
| Largest request | 29,383 |
| Output | 10.7k |
| Estimated cost | $0.201 |
| Wall time | 63 s |
| Search text appended | 39k characters |
| Source reads appended | 309k characters |
| Directory listings appended | 15k characters |

The largest explanation grew steadily: 861, then 1,437, then 1,876, up to 29,383 input tokens on request 10. Source reads were most of the new text. The investigation stopped because the answer was accepted, not because the context filled up.

## Decision

Context compaction was not implemented. A request of this size does not need it, and replacing the cached prefix would spend cache-write rates on text that is currently billed as a cache read. Cutting source reads to shrink the suffix would remove the evidence the citations depend on. Duplicate reads are too rare to be worth a second copy policy.

Investigations now record the input size of each request and the characters appended for search results, source reads, directory listings, and registry results. Those counters do not change what the model sees, so the Phase 3 token totals remain the before-and-after for this decision.

## Limits that remain

A much longer investigation can still accumulate past a comfortable request. At the observed pace, roughly 2,000 to 5,000 new input tokens per turn, a single investigation would need on the order of 50 turns to reach the long-context threshold. The current questions stop well before that. If a later benchmark crosses it, the first change to measure is a smaller new tool result, not a rewrite of the cached prefix. Cache-write cost will still track whatever new text is appended.
