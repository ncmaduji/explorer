import { readdir } from "node:fs/promises";
import path from "node:path";
import { isExcludedPath } from "../exclusion.ts";
import { getRootPath } from "../rootPath.ts";

export type Citation = {
  path: string;
  startLine: number;
  endLine: number;
};

// One line readFile returned, with the repository-relative path it came from.
export type ReadLine = {
  path: string;
  lineNumber: number;
};

export type CitationResult = {
  pass: boolean;
  unreadLines: number[];
};

// Did readFile return every line this citation points to?
// An exact repository-relative path is used as written. A shortened path is
// accepted only when one known file has that path as a suffix.
export async function validateCitation(
  citation: Citation,
  linesRead: ReadLine[],
): Promise<CitationResult> {
  const resolvedPath = await resolveCitationPath(citation.path, linesRead);
  const returned = new Set(
    linesRead
      .filter((line) => normalizePath(line.path) === resolvedPath)
      .map((line) => line.lineNumber),
  );
  const unreadLines: number[] = [];

  for (let line = citation.startLine; line <= citation.endLine; line++) {
    if (!returned.has(line)) unreadLines.push(line);
  }

  return {
    pass: unreadLines.length === 0,
    unreadLines,
  };
}

// Exact path wins, including when that same name is also a suffix of another file.
// Zero matches and more than one match both fail the citation.
async function resolveCitationPath(
  citationPath: string,
  linesRead: ReadLine[],
): Promise<string | undefined> {
  const cited = normalizePath(citationPath);
  const known = new Set(await listRepositoryFiles());
  for (const line of linesRead) {
    known.add(normalizePath(line.path));
  }

  if (known.has(cited)) return cited;

  const suffix = `/${cited}`;
  const matches = [...known].filter((file) => file.endsWith(suffix));
  if (matches.length === 1) return matches[0];
  return undefined;
}

function normalizePath(filePath: string): string {
  return path.posix.normalize(filePath.split("\\").join("/"));
}

let repositoryFiles: Promise<string[]> | undefined;
let indexedRoot: string | undefined;

function listRepositoryFiles(): Promise<string[]> {
  const root = path.resolve(getRootPath());
  if (!repositoryFiles || indexedRoot !== root) {
    indexedRoot = root;
    repositoryFiles = walkRepository(root);
  }
  return repositoryFiles;
}

async function walkRepository(dir: string): Promise<string[]> {
  const files: string[] = [];
  await visit(dir, files);
  return files;
}

async function visit(dir: string, files: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  const resolvedRoot = path.resolve(getRootPath());
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;

    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(resolvedRoot, fullPath).split(path.sep).join("/");
    if (isExcludedPath(relativePath)) continue;

    if (entry.isDirectory()) {
      await visit(fullPath, files);
      continue;
    }

    if (!entry.isFile()) continue;

    files.push(relativePath);
  }
}

// Citations look like frontend/src/App.tsx:5-14, including en dashes.
const citationPattern =
  /([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?:\s*[-–—]\s*(\d+))?/g;

export function findCitations(answer: string): Citation[] {
  const citations: Citation[] = [];

  for (const match of answer.matchAll(citationPattern)) {
    const path = match[1];
    const startLine = Number(match[2]);
    const endLine = match[3] === undefined ? startLine : Number(match[3]);
    citations.push({ path, startLine, endLine });
  }

  return citations;
}
