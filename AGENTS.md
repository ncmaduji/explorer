# Explorer agent guide

This app answers questions about the lookup repo at `/Users/nnamdichuka-maduji/Desktop/lookup/`. The model calls `search_files` and `read_file`. This app runs those tools and checks citations after the answer.

## Layout

- `index.ts` is the tool loop. It records lines returned by `read_file` and calls `validateCitation` after the final answer.
- `search/searchFilesTool.ts` and `read/readFileTools.ts` are the tool schemas.
- `search/runSearchFiles.ts` and `read/runReadFile.ts` parse arguments and keep paths inside the lookup root.
- `search/searchFiles.ts` and `read/readFile.ts` do the file work.
- `read/validateCitation.ts` checks that a citation’s lines were sent to the model.
- `rootPath.ts` is the absolute lookup root. `readLines.ts` splits a file into lines.

## Behavior to preserve

- `searchFile(path, keyword)` returns `{ path, lineNumber, text }[]`. `path` is relative to the lookup root. `text` is the full line.
- `searchFiles(keyword)` walks that root, skips `.git`, `node_modules`, `build`, `dist`, and `.next`, skips symlinks, and stops at 10 matches.
- `readFile(path, startLine, endLine)` returns `{ lineNumber, text }[]` for an integer range starting at 1 or later. It opens `rootPath + path`.
- `validateCitation` returns `{ pass, unreadLines }`. A pass means every cited line for that path was recorded. It does not judge whether the lines support the claim.
- `findCitations` matches `path:start-end` only. A single `path:line` is a one-line range.
- Start `linesRead` empty for each prompt. Record a line only after a successful `read_file`. Send the model `read.lines`, not the path wrapper.
- Reject paths that resolve outside the lookup root. Do not edit files in the lookup repo.
- Keep the model string in the `model` constant. Do not put an API key in the repo. The OpenAI client reads `OPENAI_API_KEY`.
- Check `process.argv` before constructing `OpenAI`, so a missing prompt prints usage instead of a missing-key error.

## Changes

Add only the files and behavior that were asked for. Do not add a test file, a CLI runner, or a debug log unless requested. Imports use `.ts` extensions.
