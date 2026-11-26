# Explorer

Explorer answers a question about the lookup repo by letting a model search and read files. After the answer, it flags any citation whose lines were not actually returned.

The lookup repo is `/Users/nnamdichuka-maduji/Desktop/lookup/`. This app does not modify it.

## Run

Set `OPENAI_API_KEY`, then:

```bash
npm start -- "When the notes list has finished loading and there are no notes, what does the user see?"
```

With no prompt, the app prints:

```text
Usage: npm start -- "your prompt"
```

Run TypeScript with `tsx`. This project does not emit JavaScript.

## What happens

1. The prompt goes to the model with two tools, `search_files` and `read_file`.
2. `search_files` walks the lookup repo and returns up to 10 matches. An empty result goes back to the model, which can search again.
3. `read_file` returns the requested lines. The app records each returned line number for that relative path.
4. The loop repeats until the model writes an answer.
5. Citations shaped like `frontend/src/components/NoteList.tsx:28-33` are checked against the recorded lines. A missing line is printed before the answer:

```text
Citation failed: frontend/src/components/NoteListError.tsx:5-14
Unread lines: 14
```

A citation that matches the record prints nothing. That means the model received those lines. It does not mean the lines support the claim.

## Tool arguments

`search_files` requests `{ keyword: string }`.

`read_file` requests `{ path: string, startLine: number, endLine: number | null }`. `null` reads through the end of the file.

## Return shapes

`searchFile` and `searchFiles`:

```ts
{ path: string; lineNumber: number; text: string }[]
```

`readFile`:

```ts
{ lineNumber: number; text: string }[]
```

`validateCitation`:

```ts
{ pass: boolean; unreadLines: number[] }
```

## Layout

| File | Role |
| --- | --- |
| `index.ts` | Model loop and citation check |
| `rootPath.ts` | Absolute path of the lookup repo |
| `readLines.ts` | Read a file and split lines |
| `search/searchFilesTool.ts` | `search_files` schema |
| `search/runSearchFiles.ts` | Parse a search request |
| `search/searchFiles.ts` | Search one file, or walk the repo |
| `read/readFileTools.ts` | `read_file` schema |
| `read/runReadFile.ts` | Parse a read request and confine the path |
| `read/readFile.ts` | Return a line range |
| `read/validateCitation.ts` | Find citations and compare them with recorded lines |
