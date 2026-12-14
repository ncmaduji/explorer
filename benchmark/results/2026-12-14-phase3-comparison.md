# Phase 3 retrieval comparison

Recorded 2026-12-14. Model `gpt-6.1-terra`. Nest revision `f939ae87fc4eaf736017c7a7386d8dcc953f1447`. Earlier result folders were left in place.

## What the file-open gap was

Phase 2 `filesExamined` counts every file whose contents were read while collecting a page, including files with no match. Legacy `filesExamined` counts only files that produced one of the returned hits. Those two numbers are not comparable. On the Nest Phase 2 runs, 151 searches examined 62,195 files because each search opened candidates from disk until it had 200 matches, and the next page of the same search started that scan over.

A profile of the Phase 2 scanner on Nest: repository-wide `Get` examined 140 files and stopped at the cap (80 ms cold, 10 ms when the OS cache was warm). `password` examined 1,092 files (179 ms). The second page of `Get` examined the same 140 files again.

## What was implemented

A process-local source snapshot retains the lines of files already opened, up to 32 MiB. Search and `read_file` share it. A second keyword over those files is an in-memory substring scan, not another filesystem open. Concurrent callers of the same file share one open. A later page, or the same keyword and directory, reuses the collected ranking.

Matching is unchanged: case-sensitive substring, filename tier before content, path order, page size 10, stop at 200. Retained text is not citation evidence. `clearRepositoryMap` drops the snapshot and the rankings. Changing `EXPLORER_ROOT` drops the previous snapshot. Text that would pass the 32 MiB cap is read and not retained.

This is not an inverted index. The file list from Phase 2 is still the candidate set. The change is to stop reopening files and to stop rebuilding a ranking that is already in hand.

## Retrieval benchmark, no model calls

Direct mode is the Phase 2 scan. Cold mode builds the map and fills the snapshot. Warm mode repeats the same queries. Match lists were identical on Lookup and Nest. Search time excludes map construction.

| Repository | Pass | Filesystem opens | Files examined | Search time | Map build | Reused rankings |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Lookup | Direct | 406 | 406 | 365 ms | 15 ms | 0 |
| Lookup | Cold | 112 | 294 | 167 ms | 1 ms | 1 |
| Lookup | Warm | 0 | 0 | 0 ms | 1 ms | 5 |
| Nest | Direct | 1,725 | 1,725 | 253 ms | 57 ms | 0 |
| Nest | Cold | 1,158 | 1,585 | 97 ms | 40 ms | 1 |
| Nest | Warm | 0 | 0 | 0 ms | 40 ms | 7 |

Lookup retained all 112 eligible files, 17.5 MB. Nest's query set retained 1,158 files, 4.1 MB. The cap did not bind. The Lookup size is the whole eligible tree, including large non-source files such as the tokenizer fixture. Heap growth in the direct pass is not a stable measure because the strings are short-lived. The retained-byte counter is the cost that stays.

On the Nest cold pass, `password` still examined 1,092 files, but 140 of them were already retained by `Get`, and the scan took 77 ms instead of 183 ms. The second page of `Get` did not open anything.

## End-to-end, same questions and model

Phase 3 search duration is the scan only. Saved Phase 2 search duration also included map construction on the first search of each process. That map is about 20 ms on Lookup and about 80 ms on Nest, so it does not explain the search-time drop below.

Each benchmark process pays filesystem opens until the snapshot holds the files it needs. Later questions in that process are hits. Lookup opened 112 files across 21 runs. Nest opened 2,830 files across 15 runs and retained 10.7 MB, the whole eligible tree. Phase 2 did not record opens. Its examined-file count is the closest stand-in.

| | Lookup Phase 2 | Lookup Phase 3 | Nest Phase 2 | Nest Phase 3 |
| --- | ---: | ---: | ---: | ---: |
| Runs answered | 21/21 | 21/21 | 15/15 | 15/15 |
| Failed investigations | 0 | 0 | 0 | 0 |
| Files examined | 8,933 | 5,641 | 62,195 | 39,486 |
| Filesystem opens | — | 112 | — | 2,830 |
| Cache hits | — | 5,799 | — | 36,794 |
| Search time | 6.4 s | 1.0 s | 5.7 s | 1.3 s |
| Wall time | 876 s | 836 s | 549 s | 575 s |
| Input tokens | 2.11M | 1.99M | 739k | 843k |
| Output tokens | 42.6k | 40.0k | 25.1k | 25.6k |
| Estimated cost | $0.891 | $0.841 | $0.416 | $0.425 |

Every structured submission was accepted on the first attempt. Usage was present on every response.

Lookup verdicts were unchanged: update supported, recovery unsupported and its explanation skipped, delete explained in 3 or 4 claims. Inventory verified 16, 20, and 16 features, against 18, 23, and 20 in Phase 2. Semantic inventory verified 8, 7, and 9, against 9, 10, and 8. One Phase 3 semantic run left one feature unverified, as one Phase 2 run did. That spread is model variance. The searches themselves were not capped on the inventory question.

Nest verdicts were unchanged. GET stayed supported. Account recovery stayed unsupported. Constructor injection still cited `design:paramtypes` in `injector.ts` across 6 or 7 claims. All 18 HTTP decorators were verified on every run. Route registration still ran from `request-mapping.decorator.ts` through `routes-resolver.ts` to the adapter, in 13, 11, and 10 claims.

Faster file access did not shorten the Nest investigations. Wall time and input tokens went up. The model issued 171 searches instead of 151. Lookup's token and cost totals were lower, and its wall time was about 40 seconds lower, but search time is a small part of either total.

## Limits that remain

The first touch of a file still reads it from disk. A new keyword still walks the file list and scans retained lines until it has 200 matches, so a broad Nest search can still examine about a thousand files. The 200-match cap still hides later matches. Rankings are reused only for the same keyword and directory. Edits are invisible until `clearRepositoryMap`. Past 32 MiB, extra files are read again on every search. Sharing the snapshot across investigations does not share `linesRead`.

Phase 3 makes repeated repository scanning cheaper. It does not, by itself, make the model ask for less context.
