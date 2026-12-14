# Milestone 3 final report

Recorded 2026-12-14. Model `gpt-6.1-terra`. Earlier result folders were left in place.

Live model calls are blocked. A one-token request to `gpt-6.1-terra` returned `429 You have no credits remaining`. The same error stopped Lookup `compound-semantic` run 3 during Phase 5. That failed file is still `benchmark/results/2026-12-14-phase5/compound-semantic-run3.json`. The retry was not started, because the account is still out of credit. No VS Code question was sent to the model.

What was measured on the larger repository is repository discovery and search, with no model calls. Expected answers for eight VS Code questions were read from source and saved in `benchmark/vscodeQuestions.ts`. They are ground truth for a later run. They are not explorer output.

## Repositories

Counts use the explorer's own walk: excluded directories and secret files are omitted, symlinks are skipped, and the file list is the repository map.

| | Lookup | NestJS | VS Code |
| --- | ---: | ---: | ---: |
| Checkout size | 895 MB | 21 MB | 531 MB |
| Revision | explorer default | `f939ae87fc4eaf736017c7a7386d8dcc953f1447` | `9c47e66b6fd3180b40a8166e0d5d0debdce3742f` |
| Eligible files | 112 | 2,830 | 22,012 |
| Directories | 18 | 829 | 4,641 |
| Code files | 76 | 2,311 | 16,916 |
| Code lines | 4,528 | 275,005 | 5,890,855 |
| Map build | 16 ms | 47 ms | 226 ms |

Code files are `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, and the usual native and JVM extensions. Lookup's checkout is the largest on disk because it contains dependencies and fixtures the walk skips. Its searchable tree is the smallest. VS Code's eligible tree is about 8 times Nest's file count and about 21 times Nest's code lines. Most of it is TypeScript: 16,402 `.ts` files and 255 `.tsx` files, then JSON, YAML, CSS, and Markdown. The root listing is not truncated: `src` holds 15,119 eligible files and `extensions` holds 5,916.

## Retrieval on VS Code

Raw rows are in `benchmark/results/2026-12-14-phase6-vscode-retrieval.json`.

| Query | Scope | Files examined | Opens | Cache hits | Time | Capped | Ranking reused |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| `registerCommand` | `src/vs/platform/commands` | 3 | 3 | 0 | 1 ms | no | no |
| `registerCommand` | whole tree | 1,536 | 1,536 | 0 | 252 ms | yes | no |
| `registerCommand` page 2 | whole tree | 0 | 0 | 0 | 0 ms | yes | yes |
| `dispose` | whole tree | 836 | 7 | 829 | 11 ms | yes | no |
| `ITextModel` | `src/vs/editor/common` | 150 | 150 | 0 | 17 ms | yes | no |
| `rename` | `src/vs/editor/contrib/rename` | 3 | 3 | 0 | 1 ms | no | no |
| `password` | whole tree | 5,220 | 3,681 | 1,539 | 559 ms | yes | no |
| `provideRenameEdits` | `src/vs/editor` | 1,353 | 1,200 | 153 | 145 ms | no | no |

A directory that contains the feature finishes in about a millisecond and returns every match. A repository-wide search for a common token stops at 200 matches after reading hundreds or thousands of files. The second page of `registerCommand` did not scan again.

The 32 MiB snapshot filled during the `password` search. Retained text stopped at 33,554,432 bytes and 2,620 files. That search skipped retention for 2,760 files. The following `provideRenameEdits` search still opened 1,200 files and raised the skip count to 3,960, while the retained set stayed at the cap. Once the cap is full, later files are read from disk on every search that reaches them. Files already retained are not opened again: `dispose` examined 836 files and opened 7.

The 200-match cap is the limit that hides results. On this tree a broad keyword reaches the cap before the walk finishes, so later matches are absent from the page. Narrowing the directory avoids that. Substring search still finds an exact identifier such as `provideRenameEdits` inside `src/vs/editor` without hitting the cap.

## Answer questions prepared, not run

Each expected answer below was taken from the VS Code tree before any explorer call. `benchmark/vscodeQuestions.ts` has the same text.

1. **Capability, focused.** Registering a command is supported. `CommandsRegistry.registerCommand` in `src/vs/platform/commands/common/commands.ts` stores handlers in a map of linked lists, and `getCommand` returns the first handler for an id.
2. **Capability, cross-module.** Resolving a text file is supported. `TextFileEditorModel.resolve` in `src/vs/workbench/services/textfile/common/textFileEditorModel.ts` calls `doResolve`, which uses explicit contents, then a backup for a new model, then the file.
3. **Capability, unsupported.** A built-in end-user password reset was not found. The account-recovery hit in `src` is a chat test about a GitHub sign-in invitation.
4. **Explanation, focused.** `registerCommand` validates metadata, stores the handler, and fires `onDidRegisterCommand`. `CommandService.executeCommand` in `src/vs/workbench/services/commands/common/commandService.ts` activates `onCommand:<id>` when needed, then `_tryExecuteCommand` invokes the handler.
5. **Explanation, cross-module.** `AbstractKeybindingService._dispatch` skips IME composition, and `_doDispatch` calls `ICommandService.executeCommand` when a keybinding resolves (`abstractKeybindingService.ts` around the `KbFound` branch).
6. **Inventory, scoped.** `src/vs/editor/contrib/rename/browser/rename.ts` registers `editor.action.rename`, `acceptRenameInput`, `acceptRenameInputWithPreview`, `cancelRenameInput`, `focusNextRenameSuggestion`, `focusPreviousRenameSuggestion`, `_executeDocumentRenameProvider`, and `_executePrepareRename`.
7. **Compound.** Rename is supported through `RenameAction` (`editor.action.rename`). `RenameSkeleton.provideRenameEdits` calls `provider.provideRenameEdits`. The provider method is declared on `RenameProvider` in `src/vs/editor/common/languages.ts`.
8. **Broad.** `Workbench.startup` in `src/vs/workbench/browser/workbench.ts` builds the instantiation service, resolves lifecycle and configuration services, installs the hover delegate, then calls `initLayout`. This trace crosses the workbench and was expected to be the expensive question.

Correctness of explorer answers on this tree was not measured. Citation checks on Lookup and Nest still only prove that the cited lines were shown to the model.

## What the earlier phases showed

Lookup and Nest numbers below are the completed live runs. Phase 5 Lookup is 20 answered runs. The 21st is the billing failure, kept in the original folder.

| | Lookup Phase 3 | Lookup Phase 5 | Nest Phase 3 | Nest Phase 5 |
| --- | ---: | ---: | ---: | ---: |
| Runs answered | 21/21 | 20/21 | 15/15 | 15/15 |
| Budget stops | — | 0 | — | 0 |
| Failed investigations | 0 | 0 | 0 | 0 |
| Input tokens | 1.99M | 1.84M | 843k | 901k |
| Estimated cost | $0.841 | $0.771 | $0.425 | $0.429 |
| Wall time | 836 s | 775 s | 575 s | 558 s |

On those suites the verdicts matched the independently checked behavior: Lookup can update a note and cannot recover a deleted one; Nest's `Get` decorator exists, account recovery does not, and all 18 HTTP method decorators were verified. The largest single request across Phase 3 and the Phase 4 long Nest trace was 39,142 tokens on Lookup and 29,383 on the long Nest question. Both are far under the 272,000-token long-context threshold. Cache writes, not fresh input, were the main cost.

Default budgets did not stop any of those investigations. The largest Phase 5 question used 102 tool calls, 23 model requests, 321,454 input tokens, a 47,104-token request, $0.102, and 104 seconds. The inventory tool cap is 180. Three restricted Lookup probes stopped on purpose: an inventory marked incomplete, a capability check with no verdict, and a compound question whose shared request budget stopped both parts without treating that as "unsupported."

Whether those same caps are enough for a VS Code investigation was not measured. A repository-wide search here can examine 5,220 files in 559 ms and still return only 200 matches, so a model that keeps searching the whole tree will spend its tool budget on incomplete pages. A model that stays inside a feature directory will not. That split is visible in the retrieval table. It is not yet visible in an answer.

## Architecture

Phase 1 recorded tokens, tool calls, cost, and duration, and ran the Lookup baseline.

Phase 2 built a repository map and replaced the unranked walk with directory-scoped, ranked, paginated search. Filename matches come first, then content, page size 10, collection stops at 200. Historical documents stay searchable and are marked historical. The map is what makes a 22,012-file tree listable in 226 ms.

Phase 3 kept that search and stopped reopening files. A process-local snapshot retains lines up to 32 MiB, and a later page reuses the collected ranking. A full inverted index was not added. Matching stays a case-sensitive substring check, which is enough to find `provideRenameEdits` and `registerCommand` when the directory is right. The snapshot is the part that pays for itself on a second search: `dispose` reused 829 files. On VS Code the cap binds. That is the condition Phase 3 did not see on Lookup or Nest, where the eligible trees fit in the snapshot.

Phase 4 left conversations append-only. The largest measured request was under 40,000 tokens, and cached input was the cheap part of the bill. Compaction would rewrite the prefix that prompt caching reuses. Nothing in the Lookup or Nest runs showed conversation size as the thing that stopped an investigation. VS Code could change that if a run reads large files repeatedly, and that case was not measured.

Phase 5 added one question budget shared by classification and every investigation, plus per-investigation tool, request, and time limits. Tool calls and model requests are refused before they start. Token, cost, and request-size limits are applied after the response, so that response can cross them. Aborting a request does not guarantee the provider will not bill it. Exhausting a budget is not an unsupported verdict.

Phase 6 measured the VS Code tree with that same discovery code and did not change it.

## What is reliable, and what is not

On Lookup and Nest, the explorer can classify a question, investigate a capability, explain a feature, and inventory a scoped set of exports, with citations limited to lines that investigation actually read. Repeated runs agreed on the capability verdicts. Feature counts moved between runs. Default budgets did not cut those runs off, and a deliberately small budget stopped them without inventing a verdict.

On VS Code, the explorer can build a map of 22,012 eligible files in 226 ms, search a small directory completely, reuse a ranking, and stop a broad search at 200 matches. The source snapshot helps until 32 MiB and then stops retaining new files.

It has not been shown that the model can answer the eight VS Code questions, that those answers cite the right lines, or that the default budgets leave enough room for a cross-module explanation in this tree. It has not been shown to work on an arbitrary repository, and this evaluation does not establish production readiness.

## Limits that the measurements support

Correctness on Lookup and Nest still depends on the model choosing the right lines. Validation checks that those lines were read, not that they prove the claim. Inventory coverage varies by run.

Scale shows up as search caps and the snapshot cap, not as map-build time. A 226 ms index of VS Code is cheap next to a model call. A capped repository-wide search is not a complete view of the tree. After 32 MiB, files are opened again.

The operational blocker for this phase is billing. The missing Lookup run and the VS Code question suite are waiting on credit, not on a code change.

Further work that these results do not justify yet: a lexical index, embeddings, context compaction, or higher default budgets. A later live run on the eight VS Code questions would show whether the 200-match cap and the 32 MiB snapshot change answer quality, and whether the current budgets stop a broad investigation while it still has a useful partial result.
