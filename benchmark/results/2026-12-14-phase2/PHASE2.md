# Phase 2 Lookup comparison — 2026-12-14

Directory listing and scoped, paginated search. Phase 1 results were left in `benchmark/results/2026-12-14/`. These runs are `benchmark/results/2026-12-14-phase2/`. Same seven questions, three runs each. Model `gpt-6.1-terra`, standard price estimate. 21 of 21 runs returned an answer. Usage was complete. No investigation failed, so every submitted citation passed the existing line check.

The larger-repository evaluation did not run. The Express clone was interrupted.

## Averages, phase 1 to phase 2

| Question | Tools | Searches | Reads | list_directory | LLM requests | Input tokens | Output tokens | Cost | Duration |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| What can Lookup do? | 80.3 → 89.3 | 17.7 → 13.3 | 26.0 → 26.7 | 8.3 | 13.3 → 18.3 | 302k → 346k | 4.2k → 4.6k | $0.094 → $0.096 | 92s → 103s |
| Can I update a note? | 16.7 → 21.0 | 8.3 → 11.3 | 8.3 → 6.3 | 3.3 | 8.0 → 9.3 | 44k → 44k | 704 → 819 | $0.018 → $0.020 | 22s → 27s |
| How do I delete a note? | 10.7 → 8.7 | 5.3 → 2.3 | 5.3 → 4.3 | 2.0 | 5.3 → 6.7 | 13k → 16k | 706 → 572 | $0.014 → $0.011 | 18s → 20s |
| Can I update and recover deleted notes? | 23.7 → 30.3 | 13.0 → 13.0 | 10.7 → 9.7 | 7.7 | 10.0 → 12.3 | 38k → 35k | 1.0k → 1.3k | $0.030 → $0.029 | 18s → 22s |
| Can I delete a note, and how? | 24.3 → 21.3 | 11.3 → 5.3 | 13.0 → 11.0 | 5.0 | 10.0 → 12.0 | 29k → 36k | 1.2k → 1.2k | $0.024 → $0.025 | 31s → 34s |
| Can I recover a deleted note, and how? | 13.7 → 14.7 | 8.3 → 6.3 | 5.3 → 5.3 | 3.0 | 5.7 → 6.7 | 14k → 18k | 589 → 634 | $0.014 → $0.016 | 16s → 18s |
| AI capabilities and semantic search | 90.0 → 90.3 | 35.7 → 24.7 | 35.0 → 33.3 | 14.0 | 20.7 → 20.0 | 396k → 208k | 5.0k → 5.1k | $0.118 → $0.100 | 79s → 68s |

Estimated total: **$0.94 → $0.89**.

Scoped searches were the majority. Repository-wide searches remained, especially on the inventory and semantic questions. Several searches hit the 200-match cap (`capped` averaged 1.7 on “Can I update a note?”). Truncation was reported rather than hidden.

## Outcomes

Verdicts matched phase 1. Update stayed supported. Recovery stayed unsupported, and its explanation stayed skipped. Delete stayed supported, with 3 or 4 claims. Update-and-recover stayed two unsupported checks. Inventory verified 18, 23, and 20 features (phase 1 was 17, 18, and 20). The semantic inventory verified 9, 10, and 8 (phase 1 was 10, 10, and 8).

## What Lookup shows

On this repository the map did not pay for itself except on the semantic question, where input tokens fell from 396k to 208k and wall time from 79s to 68s. Elsewhere, `list_directory` added calls and the runs were as slow or slower. Search counts fell on delete and semantic questions, and rose on the plain update question. That is not evidence the explorer scales to a larger repository. The cap at 200 matches is also a blunt limit: common words still stop early, and the model has to search again.
