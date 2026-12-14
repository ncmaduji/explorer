# Lookup baseline — 2026-12-14

Phase 1 measurement only. No repository map, cache, context compaction, or investigation budget was enabled.

## Configuration

| Item | Value |
| --- | --- |
| Date | 2026-12-14, runs from 16:04:32Z to about 16:18:21Z |
| Git commit | `aeb00649521d6d94d68741d184335f329ecd6296` (`milestone2 (#1)`) |
| Working tree | Dirty. Metrics and the baseline runner were uncommitted. The file list is in `manifest.json`. |
| Model | `gpt-6.1-terra` in `classifyIntent.ts`, `investigateCapability.ts`, `investigateFeatureExplanation.ts`, and `investigateInventory.ts` |
| Service tier | Unset on the API request. Cost uses standard rates. |
| Repository | `/Users/nnamdichuka-maduji/Desktop/lookup/` |
| Runs | 7 questions × 3, sequential. `EXPLORER_BASELINE_RUNS=3` |
| Node | v22.4.1 |
| Raw results | `benchmark/results/2026-12-14/*-runN.json` (answer and citations included) |

## Pricing

The estimate uses the standard `gpt-6.1-terra` rates recorded from the OpenAI pricing and model pages on 2026-12-14: $1 / 1M input, $0.05 / 1M cached input, $1.25 / 1M 30-minute cache writes, $2.50 / 1M 12-hour cache writes when the response reports that split, $5 / 1M output. Cached and cache-write tokens replace the input rate. A request above 272,000 input tokens would use 2× input and cache rates and 1.5× output. That multiplier did not apply: the largest single request was 51,713 input tokens.

Not included: regional, batch, flex, and fast-mode premiums. Reasoning tokens are already inside output tokens. Every response in this run included usage, so every estimate is complete under those assumptions.

Estimated total for 21 runs: **$0.94**.

## Results

Averages are the arithmetic mean of three runs. Tool, search, and read counts are question totals, including classification only in the LLM and token columns. Classification makes no repository calls. Duration is wall-clock time for `exploreQuestion`. Repeated searches and repeated or overlapping reads are inside one investigation. Cross-investigation counts are duplicate retrieval across investigations of the same question. Token totals are the sum of each API response’s `total_tokens`.

| Question | Tools | Searches | Reads | LLM requests | Input tokens | Output tokens | Largest input | Cached input | Cost | Duration | Repeated searches | Repeated reads | Overlapping reads | Cross searches | Cross repeated reads | Cross overlapping reads |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| What can Lookup do? | 80.3 | 17.7 | 26.0 | 13.3 | 301,969 | 4,208 | 47,185 | 253,759 | $0.094 | 92.2s | 0.3 | 0 | 1.3 | 0 | 0 | 0 |
| Can I update a note? | 16.7 | 8.3 | 8.3 | 8.0 | 44,334 | 704 | 9,900 | 33,508 | $0.018 | 21.8s | 0 | 0 | 0 | 0 | 0 | 0 |
| How do I delete a note? | 10.7 | 5.3 | 5.3 | 5.3 | 13,491 | 706 | 7,243 | 4,780 | $0.014 | 17.7s | 0 | 0 | 0 | 0 | 0 | 0 |
| Can I update and recover deleted notes? | 23.7 | 13.0 | 10.7 | 10.0 | 37,516 | 1,045 | 9,938 | 17,801 | $0.030 | 17.9s | 0 | 0 | 0.3 | 2.0 | 1.0 | 3.0 |
| Can I delete a note, and how do I do it? | 24.3 | 11.3 | 13.0 | 10.0 | 29,342 | 1,207 | 7,054 | 15,091 | $0.024 | 30.7s | 0 | 0 | 0.3 | 2.7 | 2.0 | 1.7 |
| Can I recover a deleted note, and how do I do it? | 13.7 | 8.3 | 5.3 | 5.7 | 14,013 | 589 | 7,017 | 5,328 | $0.014 | 16.4s | 0 | 0 | 0 | 0 | 0 | 0 |
| What AI capabilities does Lookup provide, and how does semantic search work internally? | 90.0 | 35.7 | 35.0 | 20.7 | 396,011 | 5,023 | 43,788 | 334,965 | $0.118 | 79.2s | 0 | 0 | 2.0 | 1.3 | 1.0 | 2.7 |

### Variability

| Question | Tool calls | Total tokens | Duration |
| --- | --- | --- | --- |
| What can Lookup do? | 68–95 | 216,457–379,457 | 86.3–102.2s |
| Can I update a note? | 15–18 | 40,989–49,345 | 21.0–22.6s |
| How do I delete a note? | 8–14 | 12,779–15,584 | 15.1–20.1s |
| Can I update and recover deleted notes? | 23–24 | 30,002–53,271 | 16.5–20.0s |
| Can I delete a note, and how do I do it? | 23–25 | 25,817–32,979 | 27.0–32.8s |
| Can I recover a deleted note, and how do I do it? | 11–15 | 10,231–19,463 | 13.1–19.0s |
| What AI capabilities does Lookup provide, and how does semantic search work internally? | 85–94 | 380,713–436,146 | 77.7–81.3s |

The widest swings are inventory tool calls (68–95) and inventory total tokens (216k–379k). Narrow capability and explanation questions stay inside a few seconds and a few tool calls.

## Outcomes

21 of 21 runs returned `answered`. Usage was complete on every response. No run threw, and no investigation finished as `failed`. Every structured submission that happened was accepted on the first attempt. `verify_feature` had no rejections.

| Question | Completion | What the three runs concluded |
| --- | --- | --- |
| What can Lookup do? | 3/3 inventory completed | 17, 18, and 20 verified features. None left unverified. |
| Can I update a note? | 3/3 capability completed | Supported each time. |
| How do I delete a note? | 3/3 explanation completed | 4, 3, and 4 claims. |
| Can I update and recover deleted notes? | 3/3, two capability checks each | Both checks unsupported each time. The classifier asked whether deleted notes can be updated, and whether deleted notes can be recovered. |
| Can I delete a note, and how do I do it? | 3/3 capability and 3/3 explanation | Supported, then an explanation of 4, 3, and 4 claims. |
| Can I recover a deleted note, and how do I do it? | 3/3 capability completed; explanation skipped 3/3 | Unsupported each time, so the explanation was skipped as designed. |
| AI capabilities and semantic search | 3/3 inventory and 3/3 explanation | Inventory verified 10, 10, and 8 features (one run also left 1 unverified). Explanations had 10, 12, and 12 claims. |

On the inventory question, registry calls were 34, 36, and 40 of 68, 78, and 95 tool calls. The rest were searches and reads.

Answers and source citations are stored on each run’s `answer` field. One pair is worth keeping in view for later quality checks: “Can I update a note?” was supported from the editor and `updateNote`. The compound question was not that check. It was classified as updating a note that has already been deleted, and that narrower check was unsupported because delete removes the row.

## What the measurements point to

These are observations on Lookup, three runs each. They are not a claim about a 50,000-file repository.

1. **Broad questions dominate cost and time, and they do it with many distinct searches.** Inventory plus the semantic question are about $0.64 of the $0.94 total. They average 18 and 36 searches. Inside a single investigation, a repeated keyword happened once in 21 runs. The model is issuing new keywords, which matches a search that returns at most 10 matches in directory walk order. The first change to measure is a repository map or directory-scoped search, so discovery can narrow before another full-tree keyword scan.

2. **Duplicate work shows up across investigations, not inside one.** Exact repeated reads were zero in every run. When a compound question actually ran two investigations, the later one repeated 1–4 searches and overlapped several read ranges (delete, update-and-recover, and semantic). When the explanation was skipped, cross-investigation duplication was zero. Sharing retrieved files across concurrent investigations is the second change, and it is smaller than the search fan-out above.

3. **Resending the conversation makes cumulative input large, and prompt caching already covers most of it.** Semantic search averaged 396,011 input tokens across about 21 requests, while the largest single request averaged 43,788. Cached input was 334,965 of those 396,011. No request approached 272,000 input tokens. On this repo, context compaction would be aimed at cache writes and at the uncached remainder, not at a context window that is about to overflow. It is not the first Lookup bottleneck.

4. **Exact-call caching and investigation budgets are not where this baseline spent its time.** Identical searches and identical reads inside one investigation were rare. Nothing failed, timed out, or needed a second validation attempt. A budget is a guard for a larger repository. It is not the efficiency change this Lookup data supports doing first.
