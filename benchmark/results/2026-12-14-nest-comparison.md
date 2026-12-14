# NestJS Phase 2 comparison

Recorded 2026-12-14. Model `gpt-6.1-terra`. Nest revision `f939ae87fc4eaf736017c7a7386d8dcc953f1447` (`ci: sweep open pull requests the content guard has not scanned (#18896)`), clean tree. Legacy used `EXPLORER_LEGACY_DISCOVERY=1`. Phase 2 left that variable unset. Both used `EXPLORER_ROOT=/Users/nnamdichuka-maduji/Desktop/nest`. Raw runs: `benchmark/results/2026-12-14-nest-legacy/` and `benchmark/results/2026-12-14-nest-phase2/`. Lookup results in `2026-12-14/` and `2026-12-14-phase2/` were not rewritten.

## Repository size

Eligible counts use the explorer index rules: skip excluded paths and symlinks.

| Repository | Eligible files | Directories | Source files | Source lines |
| --- | ---: | ---: | ---: | ---: |
| Lookup | 112 | 18 | 76 | 4,528 |
| Nest | 2,830 | 829 | 2,311 | 275,005 |

Nest is about 30 times the source files and about 61 times the source lines. The index built in 56 ms.

## Questions and expected answers

These were read from Nest before either run.

1. **capability-get.** Can a NestJS application declare an HTTP GET route handler using a method decorator? Supported. `Get` is `createMappingDecorator(RequestMethod.GET)` in `packages/common/decorators/http/request-mapping.decorator.ts` (line 57). `RequestMapping` stores path and method metadata.
2. **capability-recovery.** Does the NestJS framework itself provide a built-in password-reset or account-recovery flow for an application's end users? Unsupported. Password hits in `packages/` are logger redaction, not an account-recovery feature. Sample apps are not framework features.
3. **explanation-di.** How does NestJS determine a class's constructor dependencies and supply them when it creates an instance? `reflectConstructorParams` reads `PARAMTYPES_METADATA` (`packages/core/injector/injector.ts` lines 657–665). `resolveConstructorParams` runs before `instantiateClass` (lines 279–286).
4. **inventory-http.** What HTTP method route-handler decorators does `@nestjs/common` provide? Eighteen exports in `request-mapping.decorator.ts`: `RequestMapping`, `Post`, `Get`, `Delete`, `Put`, `Patch`, `Options`, `Head`, `All`, `Search`, `QueryMethod`, `Propfind`, `Proppatch`, `Mkcol`, `Copy`, `Move`, `Lock`, `Unlock`.
5. **explanation-routing.** How does a controller method become a registered HTTP route, from the decorator to the HTTP adapter? The decorator writes path and method metadata. `RoutesResolver.resolve` walks modules and controllers (`packages/core/router/routes-resolver.ts` lines 70–86). `RouterExplorer` reads the controller path and `applyCallbackToRouter` binds the handler on the adapter (`packages/core/router/router-explorer.ts`).

## Correctness and completeness

All 30 runs answered. No investigation failed. No structured submission was rejected. Every inventory feature was verified, so every citation passed the deterministic check that the cited lines had been read in that investigation. Usage was present on every response.

| Question | Legacy | Phase 2 |
| --- | --- | --- |
| GET decorator | Supported, 3/3. Cites `Get` and `RequestMapping`. | Supported, 3/3. Same files. |
| Account recovery | Unsupported, 3/3. Evidence is the core module and the JWT sample, which have no recovery controller. | Unsupported, 3/3. Same kind of evidence. |
| Constructor injection | 6–7 verified claims, 3/3. Covers `design:paramtypes`, `@Inject`, lookup, optional dependencies, and `new metatype(...instances)`. | 6–7 verified claims, 3/3. Same mechanism. |
| HTTP decorators | 18/18 exports, 0 unverified, 3/3. | 18/18 exports, 0 unverified, 3/3. Run 1 also verified path selection on a method decorator. |
| Route registration | 10–14 verified claims, 3/3. Spans `packages/common` and `packages/core/router`, through the adapter method. | 9–12 verified claims, 3/3. Same span. |

Answer quality did not separate the two implementations. Citation checks confirm the lines were shown to the model. They do not prove the prose is right; the scoring above is a separate reading against the source.

## Averages, three runs

Cost is estimated USD. Duration is question wall time in seconds. Legacy does not report truncation. Phase 2 `trunc` is the average number of searches whose returned page was not the full match set. `exam` is files opened while searching.

| Question | Impl | Tools | Search | Read | List | LLM | Input | Output | Cost | Seconds | Trunc | Scoped | Wide | Exam |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GET | Legacy | 11.7 | 7.7 | 4.0 | 0 | 6.3 | 16,020 | 539 | 0.010 | 20.0 | — | 0 | 7.7 | 16 |
| GET | Phase 2 | 9.7 | 4.0 | 3.0 | 2.7 | 6.0 | 11,809 | 531 | 0.010 | 16.2 | 0.7 | 3.7 | 0 | 804 |
| Recovery | Legacy | 28.7 | 21.0 | 7.7 | 0 | 8.0 | 26,545 | 1,064 | 0.019 | 40.2 | — | 0 | 21.0 | 35 |
| Recovery | Phase 2 | 25.0 | 16.0 | 7.0 | 2.0 | 8.3 | 30,687 | 1,080 | 0.020 | 28.3 | 5.3 | 13.0 | 1.3 | 10,334 |
| Injection | Legacy | 20.0 | 9.0 | 11.0 | 0 | 7.3 | 60,099 | 1,587 | 0.032 | 33.3 | — | 0 | 9.0 | 29 |
| Injection | Phase 2 | 24.0 | 9.3 | 12.7 | 2.0 | 8.7 | 58,479 | 1,717 | 0.033 | 36.1 | 2.7 | 7.3 | 1.0 | 4,734 |
| Decorators | Legacy | 57.0 | 13.0 | 8.0 | 0 | 10.3 | 66,329 | 3,126 | 0.037 | 64.5 | — | 0 | 13.0 | 42 |
| Decorators | Phase 2 | 49.7 | 6.0 | 5.0 | 2.0 | 10.3 | 47,555 | 2,775 | 0.031 | 54.9 | 1.0 | 6.0 | 0 | 2,058 |
| Routing | Legacy | 25.3 | 11.7 | 13.7 | 0 | 7.3 | 57,633 | 1,990 | 0.036 | 39.3 | — | 0 | 11.7 | 20 |
| Routing | Phase 2 | 31.7 | 15.0 | 14.7 | 2.0 | 10.0 | 97,746 | 2,266 | 0.045 | 47.7 | 2.7 | 14.0 | 0 | 2,802 |

Totals across 15 runs: legacy 428 tool calls, 187 searches, 133 reads, 679,880 input tokens, $0.401, 592 s of question wall time, 426 files examined. Phase 2: 420 tool calls, 151 searches, 127 reads, 738,831 input tokens, $0.416, 549 s, 62,195 files examined. Phase 2 reported 37 truncated searches. Neither implementation hit the 200-match collection cap.

## What changed on the larger repository

Phase 2 helped the scoped decorator inventory: fewer searches and reads, about 28% less input, about 15% less estimated cost, and about 10 seconds less wall time, with the same complete decorator list. The GET question was a smaller version of that: fewer searches, less input, a few seconds faster, same cost and same answer.

The cross-module routing explanation went the other way. Phase 2 used more searches, about 70% more input tokens, and cost about $0.045 versus $0.036, while the answers stayed complete. Constructor injection was close on tokens and cost and a little slower with Phase 2.

The absence question shows the search-work gap. Phase 2 finished faster on the clock and used fewer model searches, but it opened about 10,000 files per run and returned truncated pages on roughly five searches per run. Legacy stopped after a handful of directory-order hits and never reported whether more matches existed. The 200-match cap did not bind on any of these questions.

Phase 2 is a measurable improvement when the model can name the right package and stay there. It is not a general reduction in tokens, cost, or search work on this repository. These 30 runs do not show that the explorer scales to arbitrary repository size.
