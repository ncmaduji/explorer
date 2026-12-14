# Explorer agent guide

This app answers questions about the lookup repo at `/Users/nnamdichuka-maduji/Desktop/lookup/`. The model calls `search_files`, `read_file`, `record_feature`, and `verify_feature`. This app runs those tools and checks citations after the answer.

## Layout

- `index.ts` classifies a question, runs the matching investigations, and prints the composed answer.
- `exploreQuestion.ts` connects classification, orchestration, and response composition. A classification failure is returned without starting an investigation.
- `composeResponse.ts` renders an orchestration result in classifier order by delegating to the capability, explanation, and registry renderers. A skipped explanation is omitted. It makes no model call.
- `investigateInventory.ts` investigates one feature-inventory question with `search_files`, `read_file`, `record_feature`, and `verify_feature`. It returns the completed registry, or a failure. Its read history belongs to that call.
- `orchestrateInvestigation.ts` runs classified intents. Independent intents run concurrently. An explanation waits for a valid capability dependency and is skipped only when that check is unsupported. Invalid dependencies are ignored and recorded as warnings. Results stay in classifier order. It does not call the classifier or compose the final response.
- `registry.ts` stores discovered features. `recordFeature` adds a candidate once. `verifyFeature` calls `validateCitation` and marks the feature verified only when every citation passes. A failed verification is returned to the model and the feature stays unchanged.
- `registryTools.ts`, `search/searchFilesTool.ts`, and `read/readFileTools.ts` are the tool schemas.
- `structuredAnswer.ts` defines the structured final answer. `validateStructuredAnswer` compares it with the registry and returns an explanation for every failed rule. `renderRegistry` prints every verified feature from its stored name, capability, and citations, then lists unverified candidates separately.
- `synthesizeAnswer.ts` makes a separate model call with the question and the completed registry. It does not offer investigation tools, validates the structured answer, and renders it when validation passes. It is not connected to the investigation loop and does not retry.
- `classifyIntent.ts` classifies a question into one or more intents before investigation. A feature explanation may name the index of the capability check it depends on. The application stores the original question and does not use repository tools. It is not connected to the investigation loop.
- `capabilityInvestigation.ts` defines one capability conclusion. `validateCapabilityInvestigation` checks its explanation, citations, and limitation, and reuses `validateCitation`. It is not connected to the investigation loop.
- `investigateCapability.ts` investigates one capability question with `search_files` and `read_file`, requests a structured finding, and sends validation errors back into that conversation for up to three attempts. A completed result carries the validated finding. A failed result carries the validator errors and no finding. It does not use the feature registry or the classifier.
- `renderCapability.ts` prints a completed capability finding from its verdict, explanation, limitation, and citations. A failed investigation prints a failure message. It makes no model call and is not connected to the classifier.
- `featureExplanation.ts` defines one feature explanation as an ordered list of claims. `validateFeatureExplanation` checks each claim's text, status, citations, and limitation, and reuses `validateCitation`. It is not connected to the classifier.
- `investigateFeatureExplanation.ts` investigates one feature question with `search_files` and `read_file`, requests an ordered list of claims, and sends validation errors back into that conversation for up to three attempts. A completed result carries the validated explanation. A failed result carries the validator errors and no explanation. It does not use the feature registry or the classifier.
- `renderFeatureExplanation.ts` prints a completed feature explanation from its question and claims. Verified claims keep their wording and citations. Unverified claims are printed as uncertainty. A failed investigation prints a failure message. It makes no model call and is not connected to the classifier.
- `search/runSearchFiles.ts` and `read/runReadFile.ts` parse arguments and keep paths inside the lookup root.
- `search/searchFiles.ts` and `read/readFile.ts` do the file work.
- `exclusion.ts` is the shared skip list for search, read, and citation path resolution. Historical docs stay visible and are marked as historical evidence.
- `read/validateCitation.ts` checks that a citation’s lines were sent to the model.
- `rootPath.ts` is the absolute lookup root. `readLines.ts` splits a file into lines.

## Behavior to preserve

- `searchFile(path, keyword)` returns `{ path, lineNumber, text }[]`. `path` is relative to the lookup root. `text` is the full line. Historical matches also include `evidence: "historical"`.
- `searchFiles(keyword)` walks that root, skips excluded directories and files from `exclusion.ts`, skips symlinks, and stops at 10 matches. README files and application source stay searchable. Historical documentation stays searchable and is marked `evidence: "historical"`.
- `readFile(path, startLine, endLine)` returns `{ lineNumber, text }[]` for an integer range starting at 1 or later. It opens `rootPath + path` and refuses an excluded path. A historical doc is still read, and `runReadFile` reports `evidence: "historical"`.
- `classifyIntent` stores `dependsOn` when the model supplies an index and omits it when the model supplies null. It does not check that the index points at a capability check.
- `validateCitation` returns `{ pass, unreadLines }`. A pass means every cited line for that path was recorded. It does not judge whether the lines support the claim.
- `validateCapabilityInvestigation` checks one conclusion. Supported and unsupported findings need a non-empty explanation and at least one citation that passes `validateCitation`. An inconclusive finding needs a non-empty explanation and a non-empty limitation. Every supplied citation must pass `validateCitation`. A pass does not prove the conclusion.
- `investigateCapability` starts `linesRead` empty for one capability question. It records a line only after a successful `read_file`. A rejected finding stays in the same conversation with the validator errors. After three rejections the result is a failure with those errors and no finding.
- `renderCapabilityInvestigation` opens from the verdict, then prints the stored explanation, any limitation, and the stored citations. An empty citation list omits the source list. A failed result prints only the failure message.
- `validateFeatureExplanation` checks one explanation. It needs at least one claim. A verified claim needs non-empty text and at least one citation that passes `validateCitation`. An unverified claim needs non-empty text, a non-empty limitation, and no citations. An explanation whose claims are all unverified can pass. A pass does not prove a claim.
- `investigateFeatureExplanation` starts `linesRead` empty for one feature question. It records a line only after a successful `read_file`. The stored question is the one the application received. A rejected explanation stays in the same conversation with the validator errors. After three rejections the result is a failure with those errors and no explanation.
- `renderFeatureExplanation` prints the question, then the claims in order. One claim is a paragraph. More than one claim is a numbered list. A verified claim is followed by its stored citations. An unverified claim is prefixed so its text is not stated as fact, and its limitation is included. A failed result prints only the failure message.
- `investigateInventory` starts `linesRead` and the feature registry empty for one inventory question. A thrown investigation returns a failed result.
- `orchestrateInvestigation` assigns each intent an id and investigates it at most once. A `dependsOn` link is kept only when the dependent intent is a feature explanation and the target is an in-range capability check. Any other link is ignored and recorded as a warning. A dependent explanation runs unless that capability check completes with an unsupported verdict. An unexpected exception becomes that intent's failed outcome and does not discard the other outcomes.
- `composeResponse` prints one direct answer when one outcome is visible. A compound result keeps the original question, then each visible intent in order. Skipped explanations are left out of the answer. A failed outcome prints the failure message and leaves the other outcomes in place.
- `exploreQuestion` stores the classifier's original question and passes the classified intents to the orchestrator. When classification throws, no investigation starts.
- `findCitations` matches `path:start-end` only. A single `path:line` is a one-line range.
- Start `linesRead` and the feature registry empty for each prompt. Record a line only after a successful `read_file`. Send the model `read.lines`, not the path wrapper. For a historical doc, send `{ evidence: "historical", lines }`.
- Reject paths that resolve outside the lookup root. Do not edit files in the lookup repo.
- Keep the model string in the `model` constant. Do not put an API key in the repo. The OpenAI client reads `OPENAI_API_KEY`.
- Check `process.argv` before constructing `OpenAI`, so a missing prompt prints usage instead of a missing-key error.

## Changes

Add only the files and behavior that were asked for. Do not add a test file, a CLI runner, or a debug log unless requested. Imports use `.ts` extensions.
