import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { clearRepositoryMap, listDirectory } from "../repositoryMap.ts";
import { runSearchFiles } from "./runSearchFiles.ts";
import { SEARCH_COLLECT_CAP, searchRepository } from "./searchFiles.ts";

const previousRoot = process.env.EXPLORER_ROOT;
let root = "";

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), "explorer-discovery-"));
  await mkdir(path.join(root, "src", "notes"), { recursive: true });
  await mkdir(path.join(root, "src", "other"), { recursive: true });
  await mkdir(path.join(root, "node_modules", "pkg"), { recursive: true });
  await writeFile(path.join(root, "src", "saveNote.ts"), "untouched\n");
  await writeFile(path.join(root, "src", "notes", "updateNote.ts"), "export function saveNote() {}\n");
  await writeFile(path.join(root, "src", "other", "note.ts"), "saveNote appears here\n");
  await writeFile(path.join(root, "node_modules", "pkg", "index.js"), "saveNote\n");
  await writeFile(path.join(root, ".env"), "SECRET=saveNote\n");
  await writeFile(path.join(root, "README.md"), "# demo\n");
  for (let index = 0; index < 25; index += 1) {
    const name = `file-${String(index).padStart(2, "0")}.ts`;
    await writeFile(path.join(root, "src", "other", name), "token\n");
  }
  await mkdir(path.join(root, "src", "bulk"), { recursive: true });
  for (let index = 0; index < SEARCH_COLLECT_CAP + 5; index += 1) {
    const name = `bulk-${String(index).padStart(3, "0")}.ts`;
    await writeFile(path.join(root, "src", "bulk", name), "many\n");
  }
  await mkdir(path.join(root, "linked"), { recursive: true });
  await writeFile(path.join(root, "linked", "hidden.ts"), "saveNote\n");
  await symlink(path.join(root, "linked"), path.join(root, "src", "linked"), "dir");
  process.env.EXPLORER_ROOT = root;
  clearRepositoryMap();
});

after(() => {
  if (previousRoot === undefined) delete process.env.EXPLORER_ROOT;
  else process.env.EXPLORER_ROOT = previousRoot;
  clearRepositoryMap();
});

describe("repository discovery", () => {
  it("lists the root without excluded directories and marks entry points", async () => {
    const listing = await listDirectory(null);
    const paths = listing.directories.map((directory) => directory.path);
    assert.ok(paths.includes("src"));
    assert.equal(paths.includes("node_modules"), false);
    assert.equal(listing.files.includes(".env"), false);
    assert.ok(listing.entryPoints.includes("README.md"));
    assert.equal(listing.truncated, false);
  });

  it("rejects paths outside the root, missing directories, files, and excluded directories", async () => {
    await assert.rejects(() => listDirectory("../outside"), /outside the root/);
    await assert.rejects(() => searchRepository("saveNote", { directory: "../outside", offset: 0 }), /outside the root/);
    await assert.rejects(() => listDirectory("missing"), /Directory not found/);
    await assert.rejects(() => searchRepository("saveNote", { directory: "src/saveNote.ts", offset: 0 }), /Not a directory/);
    await assert.rejects(() => listDirectory("node_modules"), /excluded/);
    await assert.rejects(() => searchRepository("saveNote", { directory: "node_modules", offset: 0 }), /excluded/);
  });

  it("scopes a search to a directory and hides excluded files", async () => {
    const page = await searchRepository("saveNote", { directory: "src/notes", offset: 0 });
    assert.deepEqual(
      page.matches.map((match) => match.path),
      ["src/notes/updateNote.ts"],
    );
    assert.equal(page.matches[0]?.match, "content");
    assert.equal(page.truncated, false);
    const whole = await searchRepository("saveNote", { directory: null, offset: 0 });
    const paths = whole.matches.map((match) => match.path);
    assert.equal(paths.includes("node_modules/pkg/index.js"), false);
    assert.equal(paths.includes(".env"), false);
    assert.equal(paths.includes("src/linked/hidden.ts"), false);
  });

  it("orders filename matches ahead of content matches and keeps that order stable", async () => {
    const first = await searchRepository("saveNote", { directory: null, offset: 0 });
    const second = await searchRepository("saveNote", { directory: null, offset: 0 });
    assert.deepEqual(first.matches, second.matches);
    assert.equal(first.matches[0]?.match, "path");
    assert.equal(first.matches[0]?.path, "src/saveNote.ts");
    assert.ok(first.matches.slice(1).every((match) => match.match === "content"));
  });

  it("pages a large match set in path order and reports truncation", async () => {
    const first = await searchRepository("token", { directory: "src/other", offset: 0 });
    const second = await searchRepository("token", { directory: "src/other", offset: first.nextOffset ?? -1 });
    const third = await searchRepository("token", { directory: "src/other", offset: second.nextOffset ?? -1 });
    assert.equal(first.matches.length, 10);
    assert.equal(first.truncated, true);
    assert.equal(first.capped, false);
    assert.equal(first.nextOffset, 10);
    assert.equal(second.matches.length, 10);
    assert.equal(second.resultReused, true);
    assert.equal(second.sourceOpens, 0);
    assert.equal(third.matches.length, 5);
    assert.equal(third.truncated, false);
    assert.equal(third.nextOffset, null);
    const paths = [...first.matches, ...second.matches, ...third.matches].map((match) => match.path);
    assert.deepEqual(paths, [...paths].sort((left, right) => left.localeCompare(right)));
    assert.equal(paths[0], "src/other/file-00.ts");
  });

  it("reports an empty page without claiming that results were truncated", async () => {
    const page = await searchRepository("not-in-the-repository", { directory: null, offset: 0 });
    assert.deepEqual(page.matches, []);
    assert.equal(page.truncated, false);
    assert.equal(page.capped, false);
  });

  it("says when the match cap stops the scan", async () => {
    const page = await searchRepository("many", { directory: "src/bulk", offset: 0 });
    assert.equal(page.capped, true);
    assert.equal(page.truncated, true);
    assert.equal(page.collected, SEARCH_COLLECT_CAP);
  });

  it("parses a scoped tool call and a null directory", async () => {
    const scoped = await runSearchFiles(
      JSON.stringify({ keyword: "saveNote", directory: "src/notes", offset: null }),
    );
    assert.equal(scoped.scoped, true);
    assert.match(scoped.body, /src\/notes\/updateNote.ts/);
    const wide = await runSearchFiles(JSON.stringify({ keyword: "not-present", directory: null, offset: 0 }));
    assert.equal(wide.scoped, false);
    const body = JSON.parse(wide.body) as { matches: unknown[]; truncated: boolean };
    assert.deepEqual(body.matches, []);
    assert.equal(body.truncated, false);
  });
});
