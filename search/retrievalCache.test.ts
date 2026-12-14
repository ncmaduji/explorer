import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { clearRepositoryMap } from "../repositoryMap.ts";
import { readFile } from "../read/readFile.ts";
import { validateCitation } from "../read/validateCitation.ts";
import {
  DEFAULT_SOURCE_CACHE_BYTES,
  setSourceCacheByteCap,
  setSourceCacheEnabled,
  sourceSnapshotStats,
} from "../sourceSnapshot.ts";
import { SEARCH_PAGE_SIZE, searchRepository } from "./searchFiles.ts";

const previousRoot = process.env.EXPLORER_ROOT;
let root = "";

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), "explorer-retrieval-"));
  await mkdir(path.join(root, "src", "notes"), { recursive: true });
  await mkdir(path.join(root, "src", "other"), { recursive: true });
  await mkdir(path.join(root, "node_modules", "pkg"), { recursive: true });
  await mkdir(path.join(root, "linked"), { recursive: true });
  await writeFile(path.join(root, "src", "saveNote.ts"), "export function saveNote() {}\n");
  await writeFile(path.join(root, "src", "notes", "body.ts"), "const label = 'saveNote'\n");
  await writeFile(path.join(root, "src", "other", "plain.ts"), "nothing here\n");
  await writeFile(path.join(root, "node_modules", "pkg", "index.js"), "saveNote\n");
  await writeFile(path.join(root, ".env"), "SECRET=saveNote\n");
  await writeFile(path.join(root, "linked", "hidden.ts"), "saveNote\n");
  await symlink(path.join(root, "linked"), path.join(root, "src", "linked"), "dir");
  for (let index = 0; index < 12; index += 1) {
    await writeFile(path.join(root, "src", "other", `part-${index}.ts`), `token ${index}\n`);
  }
  process.env.EXPLORER_ROOT = root;
  setSourceCacheEnabled(true);
  setSourceCacheByteCap(DEFAULT_SOURCE_CACHE_BYTES);
  clearRepositoryMap();
});

after(() => {
  setSourceCacheEnabled(true);
  setSourceCacheByteCap(DEFAULT_SOURCE_CACHE_BYTES);
  if (previousRoot === undefined) delete process.env.EXPLORER_ROOT;
  else process.env.EXPLORER_ROOT = previousRoot;
  clearRepositoryMap();
});

describe("source snapshot retrieval", () => {
  it("keeps substring, filename, and content matches in ranked order", async () => {
    clearRepositoryMap();
    const page = await searchRepository("save", { directory: null, offset: 0 });
    assert.equal(page.matches[0]?.path, "src/saveNote.ts");
    assert.equal(page.matches[0]?.match, "content");
    const content = page.matches.filter((match) => match.match === "content");
    assert.ok(content.some((match) => match.path === "src/notes/body.ts" && match.text.includes("saveNote")));
    assert.equal(page.matches.some((match) => match.path === "node_modules/pkg/index.js"), false);
    assert.equal(page.matches.some((match) => match.path === ".env"), false);
    assert.equal(page.matches.some((match) => match.path === "src/linked/hidden.ts"), false);
  });

  it("scopes to a directory", async () => {
    const page = await searchRepository("save", { directory: "src/notes", offset: 0 });
    assert.deepEqual(page.matches.map((match) => match.path), ["src/notes/body.ts"]);
  });

  it("reuses a ranking for the next page and does not open those files again", async () => {
    clearRepositoryMap();
    const first = await searchRepository("token", { directory: "src/other", offset: 0 });
    const second = await searchRepository("token", { directory: "src/other", offset: SEARCH_PAGE_SIZE });
    assert.equal(first.matches.length, SEARCH_PAGE_SIZE);
    assert.equal(first.resultReused, false);
    assert.equal(first.sourceOpens, first.filesExamined);
    assert.equal(second.resultReused, true);
    assert.equal(second.sourceOpens, 0);
    assert.equal(second.filesExamined, 0);
    assert.equal(second.matches[0]?.path, "src/other/part-8.ts");
    assert.equal(second.truncated, false);
  });

  it("does not reopen a file for a different keyword once it is retained", async () => {
    clearRepositoryMap();
    const first = await searchRepository("token", { directory: "src/other", offset: 0 });
    const second = await searchRepository("nothing", { directory: "src/other", offset: 0 });
    assert.equal(first.sourceOpens > 0, true);
    assert.equal(second.resultReused, false);
    assert.equal(second.sourceOpens, 0);
    assert.ok(second.sourceCacheHits >= first.sourceOpens);
    assert.equal(second.matches[0]?.path, "src/other/plain.ts");
  });

  it("shares one filesystem open across concurrent searches", async () => {
    clearRepositoryMap();
    const [left, right] = await Promise.all([
      searchRepository("token", { directory: "src/other", offset: 0 }),
      searchRepository("token", { directory: "src/other", offset: SEARCH_PAGE_SIZE }),
    ]);
    assert.equal(left.sourceOpens + right.sourceOpens, Math.max(left.filesExamined, right.filesExamined));
    assert.equal(left.resultReused || right.resultReused, true);
    const paths = [...left.matches, ...right.matches].map((match) => match.path);
    assert.deepEqual(paths, [...paths].sort((leftPath, rightPath) => leftPath.localeCompare(rightPath)));
  });

  it("keeps the previous snapshot until the map is cleared", async () => {
    clearRepositoryMap();
    const file = path.join(root, "src", "notes", "body.ts");
    await writeFile(file, "alpha-marker\n");
    clearRepositoryMap();
    const before = await searchRepository("alpha-marker", { directory: "src/notes", offset: 0 });
    assert.equal(before.matches.length, 1);
    await writeFile(file, "beta-marker\n");
    const stale = await searchRepository("beta-marker", { directory: "src/notes", offset: 0 });
    assert.equal(stale.matches.length, 0);
    const still = await searchRepository("alpha-marker", { directory: "src/notes", offset: 0 });
    assert.equal(still.matches.length, 1);
    clearRepositoryMap();
    const fresh = await searchRepository("beta-marker", { directory: "src/notes", offset: 0 });
    assert.equal(fresh.matches[0]?.match, "content");
    if (fresh.matches[0]?.match === "content") assert.match(fresh.matches[0].text, /beta-marker/);
    await writeFile(file, "const label = 'saveNote'\n");
    clearRepositoryMap();
  });

  it("reads a file past the byte cap from disk again", async () => {
    clearRepositoryMap();
    setSourceCacheByteCap(1);
    const first = await searchRepository("plain", { directory: "src/other", offset: 0 });
    const second = await searchRepository("here", { directory: "src/other", offset: 0 });
    assert.equal(first.sourceOpens > 0, true);
    assert.equal(sourceSnapshotStats().cachedFiles, 0);
    assert.equal(second.sourceOpens > 0, true);
    setSourceCacheByteCap(DEFAULT_SOURCE_CACHE_BYTES);
    clearRepositoryMap();
  });

  it("matches a direct scan and does not treat search text as citation evidence", async () => {
    clearRepositoryMap();
    setSourceCacheEnabled(false);
    const direct = await searchRepository("save", { directory: "src/notes", offset: 0 });
    setSourceCacheEnabled(true);
    clearRepositoryMap();
    const cached = await searchRepository("save", { directory: "src/notes", offset: 0 });
    assert.deepEqual(cached.matches, direct.matches);
    assert.equal(direct.sourceOpens, direct.filesExamined);
    assert.equal(direct.sourceCacheHits, 0);

    const unread = await validateCitation(
      { path: "src/notes/body.ts", startLine: 1, endLine: 1 },
      [],
    );
    assert.equal(unread.pass, false);
    const lines = await readFile("src/notes/body.ts", 1, 1);
    const read = await validateCitation(
      { path: "src/notes/body.ts", startLine: 1, endLine: 1 },
      lines.map((line) => ({ path: "src/notes/body.ts", lineNumber: line.lineNumber })),
    );
    assert.equal(read.pass, true);
    const otherInvestigation = await validateCitation(
      { path: "src/notes/body.ts", startLine: 1, endLine: 1 },
      [],
    );
    assert.equal(otherInvestigation.pass, false);
    const again = await readFile("src/notes/body.ts", 1, 1);
    assert.deepEqual(again, lines);
    assert.equal(sourceSnapshotStats().cacheHits > 0, true);
  });
});
