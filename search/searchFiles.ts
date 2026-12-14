import { readdir } from "node:fs/promises";
import path from "node:path";
import { evidenceForPath, isExcludedPath, type Evidence } from "../exclusion.ts";
import { getRootPath } from "../rootPath.ts";
import { loadRepositoryIndex, relativePathInsideRoot, type RepositoryIndex } from "../repositoryMap.ts";
import {
  readIndexedLines,
  sourceCacheEnabled,
  sourceSnapshotGeneration,
  sourceSnapshotStats,
  type SourceAccess,
} from "../sourceSnapshot.ts";

const MAX_MATCHES = 10;
export const SEARCH_PAGE_SIZE = 10;
export const SEARCH_COLLECT_CAP = 200;
const RESULT_CACHE_LIMIT = 48;

export interface Match {
  path: string;
  lineNumber: number;
  text: string;
  evidence?: Evidence;
}

export type SearchHit =
  | (Match & { match: "content" })
  | {
      match: "path";
      path: string;
    };

export type SearchPage = {
  matches: SearchHit[];
  truncated: boolean;
  capped: boolean;
  offset: number;
  nextOffset: number | null;
  directory: string | null;
  collected: number;
  filesExamined: number;
  durationMs: number;
  repositoryFiles: number;
  mapBuildMs: number;
  sourceOpens: number;
  sourceCacheHits: number;
  sourceCacheMisses: number;
  resultReused: boolean;
  cachedSourceFiles: number;
  cachedSourceBytes: number;
  snapshotInvalidations: number;
};

type Collected = {
  hits: SearchHit[];
  capped: boolean;
  filesExamined: number;
  sourceOpens: number;
  sourceCacheHits: number;
  sourceCacheMisses: number;
  directory: string | null;
};

type Scan = {
  matches: Match[];
  access: SourceAccess;
};

let resultGeneration = -1;
let resultCache = new Map<string, Collected>();
let resultInflight = new Map<string, Promise<Collected>>();

export async function searchFile(filePath: string, keyword: string): Promise<Match[]> {
  return (await scanFile(filePath, keyword)).matches;
}

// Ranked, scoped search. Filename matches come first. At most SEARCH_COLLECT_CAP
// hits are kept; capped means later files were not read. A later page reuses
// the collected ranking instead of scanning the repository again.
export async function searchRepository(
  keyword: string,
  options: { directory: string | null; offset: number },
): Promise<SearchPage> {
  const index = await loadRepositoryIndex();
  const started = performance.now();
  const requested = options.directory === null ? null : relativePathInsideRoot(options.directory);
  const directory = requireDirectory(requested, index);
  const key = resultKey(directory, keyword);

  if (sourceCacheEnabled()) {
    const stored = storedResult(key);
    if (stored) return pageFrom(stored, options.offset, started, index, true);
    const pending = resultInflight.get(key);
    if (pending) return pageFrom(await pending, options.offset, started, index, true);
  }

  let resolveCollected: (collected: Collected) => void = () => {};
  let rejectCollected: (error: unknown) => void = () => {};
  const work = new Promise<Collected>((resolve, reject) => {
    resolveCollected = resolve;
    rejectCollected = reject;
  });
  const flights = resultInflight;
  if (sourceCacheEnabled()) flights.set(key, work);
  collect(keyword, directory, index).then(resolveCollected, rejectCollected);
  try {
    const collected = await work;
    if (sourceCacheEnabled()) rememberResult(key, collected);
    return pageFrom(collected, options.offset, started, index, false);
  } finally {
    flights.delete(key);
  }
}

export type CountedSearch = {
  matches: Match[];
  sourceOpens: number;
  sourceCacheHits: number;
  sourceCacheMisses: number;
};

// Unranked walk that stops at 10 matches in directory-entry order.
// Used only when EXPLORER_LEGACY_DISCOVERY=1.
export async function searchFiles(keyword: string): Promise<Match[]> {
  return (await searchFilesCounted(keyword)).matches;
}

export async function searchFilesCounted(keyword: string): Promise<CountedSearch> {
  const matches: Match[] = [];
  const counts = { sourceOpens: 0, sourceCacheHits: 0, sourceCacheMisses: 0 };
  await walk(path.resolve(getRootPath()), matches, keyword, counts);
  return { matches, ...counts };
}

function requireDirectory(directory: string | null, index: RepositoryIndex): string | null {
  if (directory === null || directory === "") return null;
  if (isExcludedPath(directory)) throw new Error(`Path is excluded: ${directory}`);
  if (index.directories.has(directory)) return directory;
  if (index.files.includes(directory)) throw new Error(`Not a directory: ${directory}`);
  throw new Error(`Directory not found: ${directory}`);
}

async function collect(keyword: string, directory: string | null, index: RepositoryIndex): Promise<Collected> {
  const scoped = directory === null ? index.files : index.files.filter((file) => file.startsWith(`${directory}/`));
  const pathTier: string[] = [];
  const contentTier: string[] = [];
  for (const file of scoped) {
    if (file.includes(keyword)) pathTier.push(file);
    else contentTier.push(file);
  }

  const hits: SearchHit[] = [];
  let filesExamined = 0;
  let capped = false;
  let sourceOpens = 0;
  let sourceCacheHits = 0;
  let sourceCacheMisses = 0;

  const take = async (file: string, pathMatch: boolean): Promise<boolean> => {
    if (hits.length >= SEARCH_COLLECT_CAP) {
      capped = true;
      return false;
    }
    filesExamined += 1;
    const scan = await scanFile(file, keyword);
    if (scan.access === "hit") sourceCacheHits += 1;
    else sourceOpens += 1;
    if (scan.access === "miss") sourceCacheMisses += 1;
    if (scan.matches.length === 0) {
      if (pathMatch && hits.length < SEARCH_COLLECT_CAP) hits.push({ match: "path", path: file });
      return hits.length < SEARCH_COLLECT_CAP;
    }
    for (const match of scan.matches) {
      if (hits.length >= SEARCH_COLLECT_CAP) {
        capped = true;
        return false;
      }
      hits.push({ match: "content", ...match });
    }
    return true;
  };

  for (const file of pathTier) {
    if (!(await take(file, true))) break;
  }
  if (!capped) {
    for (const file of contentTier) {
      if (!(await take(file, false))) break;
    }
  }

  return { hits, capped, filesExamined, sourceOpens, sourceCacheHits, sourceCacheMisses, directory };
}

function pageFrom(
  collected: Collected,
  offset: number,
  started: number,
  index: RepositoryIndex,
  resultReused: boolean,
): SearchPage {
  const snapshot = sourceSnapshotStats();
  const matches = collected.hits.slice(offset, offset + SEARCH_PAGE_SIZE);
  const moreCollected = offset + SEARCH_PAGE_SIZE < collected.hits.length;
  return {
    matches,
    truncated: moreCollected || collected.capped,
    capped: collected.capped,
    offset,
    nextOffset: moreCollected ? offset + matches.length : null,
    directory: collected.directory,
    collected: collected.hits.length,
    filesExamined: resultReused ? 0 : collected.filesExamined,
    durationMs: Math.round(performance.now() - started),
    repositoryFiles: index.files.length,
    mapBuildMs: index.buildMs,
    sourceOpens: resultReused ? 0 : collected.sourceOpens,
    sourceCacheHits: resultReused ? 0 : collected.sourceCacheHits,
    sourceCacheMisses: resultReused ? 0 : collected.sourceCacheMisses,
    resultReused,
    cachedSourceFiles: snapshot.cachedFiles,
    cachedSourceBytes: snapshot.cachedBytes,
    snapshotInvalidations: snapshot.invalidations,
  };
}

function resultKey(directory: string | null, keyword: string): string {
  return `${sourceSnapshotGeneration()}\0${directory ?? ""}\0${keyword}`;
}

function storedResult(key: string): Collected | undefined {
  refreshResultCache();
  const stored = resultCache.get(key);
  if (!stored) return undefined;
  resultCache.delete(key);
  resultCache.set(key, stored);
  return stored;
}

function rememberResult(key: string, collected: Collected): void {
  refreshResultCache();
  resultCache.delete(key);
  resultCache.set(key, collected);
  while (resultCache.size > RESULT_CACHE_LIMIT) {
    const oldest = resultCache.keys().next().value;
    if (oldest === undefined) break;
    resultCache.delete(oldest);
  }
}

function refreshResultCache(): void {
  const generation = sourceSnapshotGeneration();
  if (generation === resultGeneration) return;
  resultGeneration = generation;
  resultCache = new Map();
  resultInflight = new Map();
}

async function scanFile(filePath: string, keyword: string): Promise<Scan> {
  const relativePath = relativePathInsideRoot(filePath);
  if (isExcludedPath(relativePath)) throw new Error(`Path is excluded: ${relativePath}`);

  const loaded = await readIndexedLines(relativePath);
  const matches: Match[] = [];
  const evidence = evidenceForPath(relativePath);
  for (let index = 0; index < loaded.lines.length; index++) {
    const text = loaded.lines[index];
    if (!text.includes(keyword)) continue;
    matches.push({
      path: relativePath,
      lineNumber: index + 1,
      text,
      ...(evidence === undefined ? {} : { evidence }),
    });
  }
  return { matches, access: loaded.access };
}

async function walk(
  dir: string,
  matches: Match[],
  keyword: string,
  counts: Pick<CountedSearch, "sourceOpens" | "sourceCacheHits" | "sourceCacheMisses">,
): Promise<void> {
  if (matches.length >= MAX_MATCHES) return;

  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (matches.length >= MAX_MATCHES) return;
    if (entry.isSymbolicLink()) continue;

    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(path.resolve(getRootPath()), fullPath).split(path.sep).join("/");
    if (isExcludedPath(relativePath)) continue;

    if (entry.isDirectory()) {
      await walk(fullPath, matches, keyword, counts);
      continue;
    }

    if (!entry.isFile()) continue;

    const scan = await scanFile(relativePath, keyword);
    if (scan.access === "hit") counts.sourceCacheHits += 1;
    else counts.sourceOpens += 1;
    if (scan.access === "miss") counts.sourceCacheMisses += 1;
    for (const match of scan.matches) {
      if (matches.length >= MAX_MATCHES) return;
      matches.push(match);
    }
  }
}
